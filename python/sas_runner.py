#!/usr/bin/env python3
"""Shared SAS execution/result contract. Python 3.10+, standard library only."""
from __future__ import annotations
import sys
import os
# Isolate the direct entry point before importing modules shadowable by PYTHONPATH.
if __name__ == "__main__" and not sys.flags.isolated:
    raise SystemExit(os.spawnv(os.P_WAIT, sys.executable, [sys.executable, "-I", os.path.abspath(__file__), *sys.argv[1:]]))

import argparse
import ast
import codecs
import contextlib
import hashlib
import importlib.util
import json
import platform
import re
import shutil
import subprocess
import threading
import traceback
import uuid
import ctypes
from pathlib import Path
from typing import Any

LOG_ISSUE_RE = re.compile(r"^[ \t]*(?P<severity>ERROR|WARNING|エラー|警告)(?:[ \t]+(?P<code>\d+(?:-\d+)*))?[ \t]*[:：][ \t]*(?P<message>.*)$")
MAX_INPUT_BYTES = 8 * 1024 * 1024
HINTS = {
    "input": "入力fileとencodingを確認してください。stdinはUTF-8です。空入力は実行しません。",
    "arguments": "--helpで引数を確認してください。",
    "import": "選択したPython環境にSASPyをインストールし、doctorを実行してください。",
    "configuration": "doctorでcfgfile・cfgname・Java・認証・JARの各項目を確認してください。",
    "connection": "承認済み接続先、認証情報、ネットワークを確認してください。自動再実行はしません。",
    "submit": "元ログと接続状態を確認してください。再実行前にリモート処理の状態を確認してください。",
    "parse": "TEXT形式のSASログとSYSCCを取得できません。元ログを確認してください。",
    "cleanup": "セッション終了を確認できません。再実行前にSAS側の処理状態を確認してください。",
    "timeout": "時間上限です。ローカル停止とリモートSASの停止は別です。再実行前にSAS側を確認してください。",
}

_owned_job = None


def _own_process_tree() -> None:
    """Keep this invocation's children in a Windows kill-on-close Job Object."""
    global _owned_job
    if os.name != "nt":
        raise RuntimeError("This release requires Windows for SAS execution")
    if _owned_job:
        return
    from ctypes import wintypes
    class BasicLimits(ctypes.Structure):
        _fields_ = [("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64),
                    ("flags", wintypes.DWORD), ("min_ws", ctypes.c_size_t), ("max_ws", ctypes.c_size_t),
                    ("active", wintypes.DWORD), ("affinity", ctypes.c_size_t),
                    ("priority", wintypes.DWORD), ("scheduling", wintypes.DWORD)]
    class Limits(ctypes.Structure):
        _fields_ = [("basic", BasicLimits), ("io", ctypes.c_uint64 * 6),
                    ("process_memory", ctypes.c_size_t), ("job_memory", ctypes.c_size_t),
                    ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.CreateJobObjectW(None, None)
    info = Limits()
    info.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not handle or not kernel.SetInformationJobObject(handle, 9, ctypes.byref(info), ctypes.sizeof(info)) or not kernel.AssignProcessToJobObject(handle, kernel.GetCurrentProcess()):
        if handle:
            kernel.CloseHandle(handle)
        raise OSError("Cannot establish owned process cleanup")
    _owned_job = handle  # Intentionally retained until process exit; no inheritable handle.


def _json_print(payload: dict[str, Any], stream: Any = None) -> None:
    print(json.dumps(payload, ensure_ascii=False), file=stream or sys.stdout, flush=True)


def _failure(stage: str, error: str, **fields: Any) -> dict[str, Any]:
    return {"schema_version": 1, "ok": False, "failure_stage": stage,
            "error": error, "hint": HINTS.get(stage, HINTS["configuration"]), **fields}


def _read_text(path: Path, encoding: str) -> str:
    codec = codecs.lookup(encoding).name
    with path.open("rb") as stream:
        data = stream.read(MAX_INPUT_BYTES + 1)
    if len(data) > MAX_INPUT_BYTES:
        raise ValueError("Input exceeds 8 MiB")
    return data.decode("utf-8-sig" if codec == "utf-8" else encoding, errors="strict")


def _read_source(args: argparse.Namespace) -> tuple[str, str]:
    if args.file == "-":
        if hasattr(sys.stdin, "buffer"):
            data = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
            if len(data) > MAX_INPUT_BYTES:
                raise ValueError("Input exceeds 8 MiB")
            code = data.decode("utf-8-sig", errors="strict")
        else:
            code = sys.stdin.read(MAX_INPUT_BYTES + 1)
        source = "<stdin>"
    else:
        source = str(Path(args.file).resolve())
        code = _read_text(Path(source), args.encoding)
    if not code.strip():
        raise ValueError("Input is empty")
    return source, code


def _parse_issues(log: str) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    current = None
    for number, line in enumerate(log.splitlines(), 1):
        match = LOG_ISSUE_RE.match(line)
        if match:
            severity = {"エラー": "ERROR", "警告": "WARNING"}.get(match["severity"], match["severity"])
            current = {"severity": severity, "message": match["message"], "log_line": number}
            if match["code"]:
                current["code"] = match["code"]
            issues.append(current)
        elif current and line[:1].isspace() and line.strip() and not re.match(r"\s*(?:\d+\s|NOTE:|MPRINT\(|SYMBOLGEN:)", line):
            current["message"] += "\n" + line
        else:
            current = None
    return issues


def _java_status(command: str = "java") -> dict[str, Any]:
    executable = shutil.which(command)
    if not executable:
        return {"ok": False, "message": "指定Javaが見つかりません。", "command": command}
    try:
        result = subprocess.run([executable, "-version"], capture_output=True, timeout=10, check=False)
        lines = (result.stderr or result.stdout).decode("utf-8", errors="replace").splitlines()
        return {"ok": result.returncode == 0, "command": executable, "version": lines[0] if lines else "unknown"}
    except (OSError, subprocess.SubprocessError) as exc:
        return {"ok": False, "command": executable, "message": type(exc).__name__}


def _saspy_location() -> Path | None:
    spec = importlib.util.find_spec("saspy")
    return Path(spec.origin).parent if spec and spec.origin else None


def _configuration(args: argparse.Namespace, root: Path | None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Inspect literal configuration without executing Python or printing secret values."""
    explicit = getattr(args, "cfgfile", "")
    candidates = [Path(explicit).resolve()] if explicit else ([root / "sascfg_personal.py"] if root else []) + [Path.home() / ".config/saspy/sascfg_personal.py"]
    file = next((p for p in candidates if p.is_file()), None)
    if not file:
        return {"ok": False, "message": "設定がありません。信頼できるcfgfileを明示してください。"}, {}
    try:
        tree = ast.parse(_read_text(file, "utf-8"))
        values = {}
        class ResolveConstants(ast.NodeTransformer):
            def visit_Name(self, node: ast.Name) -> ast.AST:
                if node.id not in values:
                    raise ValueError("Unresolved configuration constant")
                return ast.parse(repr(values[node.id]), mode="eval").body
        for item in tree.body:
            if isinstance(item, ast.Expr) and isinstance(item.value, ast.Constant) and isinstance(item.value.value, str):
                continue
            if not isinstance(item, ast.Assign) or len(item.targets) != 1 or not isinstance(item.targets[0], ast.Name):
                raise ValueError("Dynamic configuration")
            values[item.targets[0].id] = ast.literal_eval(ResolveConstants().visit(item.value))
        names = values.get("SAS_config_names", [])
        if not isinstance(names, list) or not names or not all(isinstance(n, str) for n in names):
            raise ValueError("SAS_config_names must be a nonempty string list")
        name = getattr(args, "cfgname", "") or (names[0] if len(names) == 1 else "")
        if name not in names or not isinstance(values.get(name), dict):
            return {"ok": False, "path": str(file), "names": names, "message": "cfgnameを明示してください（未指定・不一致）。"}, {}
        config = values[name]
        if not all(isinstance(k, str) for k in config):
            raise ValueError("Invalid configuration keys")
        if values.get("SAS_config_options", {}).get("autoexec") or config.get("autoexec"):
            raise ValueError("autoexec requires a separately reviewed workflow")
        if not isinstance(config.get("java"), str) or not config["java"]:
            return {"ok": False, "path": str(file), "name": name, "message": "今回の対応対象はJava IOM設定です。"}, {}
        return {"ok": True, "path": str(file), "name": name, "method": "IOM", "inspection": "literal-only; not executed"}, config
    except (OSError, ValueError, SyntaxError, TypeError, AttributeError) as exc:
        return {"ok": False, "path": str(file), "message": "静的な設定を確認できません。リテラルの代入だけを使ってください。", "reason": type(exc).__name__}, {}


def _auth_status(config: dict[str, Any]) -> dict[str, Any]:
    if config.get("sspi"):
        return {"ok": True, "method": "IWA", "message": "資格情報の有効性は接続時に確認。"}
    if config.get("omruser") and config.get("omrpw"):
        return {"ok": True, "method": "config", "message": "設定への資格情報埋込は非推奨。値は表示しません。"}
    key = config.get("authkey")
    if not key:
        return {"ok": False, "message": "非対話認証を確認できません。authkeyまたはIWAが必要です。"}
    file = Path.home() / ("_authinfo" if os.name == "nt" else ".authinfo")
    try:
        if file.stat().st_size > 1024 * 1024:
            raise ValueError("Oversized authinfo")
        found = False
        for line in file.read_text(encoding="utf-8-sig").splitlines():
            parts = line.split()
            if parts and parts[0] == key and "user" in parts and "password" in parts:
                found = parts.index("user") + 1 < len(parts) and parts.index("password") + 1 < len(parts)
                if found:
                    break
        return {"ok": found, "method": "authinfo", "message": "該当entryあり（有効性は未確認）" if found else "該当entryがありません。"}
    except (OSError, UnicodeError, ValueError):
        return {"ok": False, "method": "authinfo", "message": "ホームのauthinfoを読み取れません。内容は表示しません。"}


def _setup(args: argparse.Namespace) -> tuple[dict[str, Any], dict[str, Any]]:
    checks: dict[str, Any] = {"python": {"ok": sys.version_info >= (3, 10), "executable": sys.executable, "version": platform.python_version()}}
    root = _saspy_location()
    try:
        with contextlib.redirect_stdout(sys.stderr):
            import saspy
        checks["saspy"] = {"ok": True, "version": getattr(saspy, "__version__", "unknown")}
    except Exception as exc:
        checks["saspy"] = {"ok": False, "message": "SASPy import failed", "reason": type(exc).__name__}
    checks["configuration"], config = _configuration(args, root)
    java = config.get("java", "java")
    if java == "java" and os.environ.get("JAVA_HOME"):
        java = str(Path(os.environ["JAVA_HOME"]) / "bin" / ("java.exe" if os.name == "nt" else "java"))
    checks["java"] = _java_status(java)
    checks["authentication"] = _auth_status(config) if config else {"ok": False, "message": "設定選択後に確認します。"}
    if root and config:
        hosts = config.get("iomhost", [])
        hosts = [hosts] if isinstance(hosts, str) else hosts
        oda = isinstance(hosts, list) and any(str(host).endswith(".oda.sas.com") for host in hosts)
        if config.get("classpath"):
            paths = str(config["classpath"]).split(os.pathsep)
            checks["jars"] = {"ok": all(Path(p).is_file() for p in paths), "message": "明示classpathのfile存在確認（互換性は未確認）。"}
        elif oda:
            required = ["sas.rutil.jar", "sas.rutil.nls.jar", "sastpj.rutil.jar"]
            missing = [n for n in required if not (root / "java/iomclient" / n).is_file()]
            checks["jars"] = {"ok": not missing, "missing": missing, "message": "ODA追加JARの存在確認。"}
        else:
            checks["jars"] = {"ok": (root / "java/saspyiom.jar").is_file(), "message": "SASPy bridge存在確認。接続先の追加要件は未確認。"}
    else:
        checks["jars"] = {"ok": False, "message": "SASPyと設定選択後に確認します。"}
    return checks, config


def doctor(args: argparse.Namespace) -> int:
    checks, _ = _setup(args)
    payload = {"schema_version": 1, "ok": all(c["ok"] for c in checks.values()), "checks": checks,
               "connection": {"status": "not_tested", "message": "doctorはSASへ接続しません。"}}
    _json_print(payload) if args.json else print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if args.strict and not payload["ok"] else 0


def _execute(args: argparse.Namespace, source: str, code: str) -> tuple[dict[str, Any], int]:
    payload: dict[str, Any] = {"schema_version": 1, "ok": False, "source": source,
        "run_id": args.run_id, "input_sha256": hashlib.sha256(code.encode("utf-8")).hexdigest(),
        "issues": [], "error_count": 0, "warning_count": 0, "log": "", "listing": "",
        "cleanup": {"status": "not_started"}}
    sas = None
    stage = "import"
    exit_code = 2
    try:
        import saspy
        stage = "configuration"
        checks, _ = _setup(args)
        if not all(c["ok"] for c in checks.values()):
            payload.update(_failure(stage, "実効設定の前提確認に失敗しました。", checks=checks))
            return payload, 2
        cfg = checks["configuration"]
        stage = "connection"
        sas = saspy.SASsession(cfgfile=cfg["path"], cfgname=cfg["name"], prompt=False)
        if hasattr(sas, "sascfg"):
            sas.sascfg.colorLOG = False
        stage = "submit"
        kwargs = {"submit_timeout": args.submit_timeout} if args.submit_timeout is not None else {}
        result = sas.submit(code, results=args.results, **kwargs)
        stage = "parse"
        if not isinstance(result, dict) or not all(isinstance(result.get(k), str) for k in ("LOG", "LST")):
            raise ValueError("SASPy result lacks LOG/LST strings")
        payload.update(log=result["LOG"], listing=result["LST"])
        if re.search(r"<(?:!doctype|html|span|div|pre)\b", result["LOG"], re.I):
            raise ValueError("HTML log is unsupported")
        issues = _parse_issues(result["LOG"])
        status = str(sas.symget("SYSCC")).strip()
        if not re.fullmatch(r"\d+", status):
            raise ValueError("SYSCC is unavailable")
        payload["sas_syscc"] = int(status)
        if int(status) > 4 and not any(i["severity"] == "ERROR" for i in issues):
            issues.append({"severity": "ERROR", "message": "SAS SYSCC=" + status + "。元ログを確認してください。"})
        elif int(status) == 4 and not any(i["severity"] == "WARNING" for i in issues):
            issues.append({"severity": "WARNING", "message": "SAS SYSCC=4。元ログを確認してください。"})
        errors = sum(i["severity"] == "ERROR" for i in issues)
        warnings = sum(i["severity"] == "WARNING" for i in issues)
        ok = errors == 0 and (not args.fail_on_warning or warnings == 0)
        payload.update(ok=ok, sas_ok=ok, issues=issues, error_count=errors, warning_count=warnings)
        exit_code = 0 if ok else 1
    except Exception as exc:
        payload.update(_failure(stage, f"{stage} failed ({type(exc).__name__})"))
        if args.traceback:
            payload["traceback"] = traceback.format_exc()
    finally:
        if sas is not None:
            try:
                # SASPy IOM can swallow errors in _endsas and set its pid to None.
                # Retain the actual Popen handle before asking SASPy to close it.
                java_process = getattr(getattr(sas, "_io", None), "pid", None)
                sas.endsas()
                if java_process is None or not callable(getattr(java_process, "poll", None)) or java_process.poll() != 0:
                    raise RuntimeError("IOM client did not exit cleanly or could not be observed")
                payload["cleanup"] = {"status": "completed", "local_exit_code": 0,
                                      "remote_stop": "not_independently_verified"}
            except Exception as exc:
                payload.update(_failure("cleanup", f"endsas failed ({type(exc).__name__})"))
                payload["cleanup"] = {"status": "failed", "remote_stop": "unknown"}
                exit_code = 2
        elif stage == "connection":
            payload["cleanup"] = {"status": "unknown", "remote_stop": "unknown"}
    return payload, exit_code


def run_sas(args: argparse.Namespace) -> int:
    try:
        source, code = _read_source(args)
    except (OSError, UnicodeError, ValueError, LookupError) as exc:
        payload = _failure("input", f"入力を読み取れません ({type(exc).__name__})")
        _json_print(payload) if args.json else print(payload["error"], file=sys.stderr)
        return 2
    try:
        _own_process_tree()
    except OSError as exc:
        payload = _failure("configuration", "起動したprocessの後始末を保証するJob Objectを設定できません。")
        _json_print(payload) if args.json else print(payload["error"], file=sys.stderr)
        return 2
    args.run_id = args.run_id or str(uuid.uuid4())
    output = sys.stdout
    gate = threading.Lock()
    finished = threading.Event()

    def deadline() -> None:
        with gate:
            if finished.is_set():
                return
            finished.set()
            payload = _failure("timeout", "SAS処理の時間上限を超えました。", source=source, run_id=args.run_id,
                               timed_out=True, cleanup={"status": "unknown", "remote_stop": "unknown"})
            _json_print(payload, output) if args.json else print(payload["error"], file=sys.stderr, flush=True)
        # Exiting closes the owned Job Object and kills its children, including Java.
        # This does not prove remote SAS termination.
        os._exit(2)

    timer = threading.Timer(args.timeout, deadline)
    timer.daemon = True
    timer.start()
    try:
        with contextlib.redirect_stdout(sys.stderr):
            payload, exit_code = _execute(args, source, code)
        with gate:
            if finished.is_set():
                return 2
            finished.set()
            if args.json:
                _json_print(payload, output)
            else:
                print(payload.get("log", ""), payload.get("listing", ""), sep="\n", file=output)
                if payload.get("error"):
                    print(payload["error"], payload.get("hint", ""), file=sys.stderr)
        return exit_code
    finally:
        timer.cancel()


class ContractParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        raise ValueError(message)


def _positive(value: str) -> float:
    number = float(value)
    if not 0 < number <= 86400:
        raise argparse.ArgumentTypeError("must be between 0 and 86400 seconds")
    return number


def build_parser() -> argparse.ArgumentParser:
    parser = ContractParser(description="Run SAS through SASPy. Each run is an independent session.")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("doctor", "run"):
        command = commands.add_parser(name)
        command.add_argument("--json", action="store_true")
        command.add_argument("--cfgname", default="")
        command.add_argument("--cfgfile", default="", help="Trusted SASPy configuration Python file.")
        if name == "doctor":
            command.add_argument("--strict", action="store_true")
            command.set_defaults(func=doctor)
        else:
            command.add_argument("file", help='SAS file, or "-" for UTF-8 stdin.')
            command.add_argument("--encoding", default="utf-8")
            command.add_argument("--results", choices=["TEXT", "HTML"], default="TEXT")
            command.add_argument("--fail-on-warning", action="store_true")
            command.add_argument("--submit-timeout", type=_positive, default=None)
            command.add_argument("--timeout", type=_positive, default=180)
            command.add_argument("--run-id", default="")
            command.add_argument("--traceback", action="store_true")
            command.set_defaults(func=run_sas)
    return parser


def _force_utf8_stdio() -> None:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="strict")


def main(argv: list[str] | None = None) -> int:
    _force_utf8_stdio()
    argv = sys.argv[1:] if argv is None else argv
    try:
        args = build_parser().parse_args(argv)
    except ValueError:
        payload = _failure("arguments", "引数が不正です。--helpで確認してください。")
        _json_print(payload) if "--json" in argv else print(payload["error"], file=sys.stderr)
        return 2
    try:
        return int(args.func(args))
    except Exception as exc:
        payload = _failure("configuration", f"Runner failed ({type(exc).__name__})")
        _json_print(payload) if args.json else print(payload["error"], file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
