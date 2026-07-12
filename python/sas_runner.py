#!/usr/bin/env python3
"""Shared SAS runner for VS Code, Codex, and other agentic IDEs.

The runner intentionally stays outside the VS Code extension runtime. Any tool
that can run Python can reuse this exact entrypoint.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import subprocess
import sys
import traceback
from pathlib import Path
from typing import Any


LOG_ISSUE_RE = re.compile(r"^(?P<severity>ERROR|WARNING):\s*(?P<message>.*)$", re.MULTILINE)


def _json_print(payload: dict[str, Any], stream: Any = None) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2), file=stream or sys.stdout)


def _read_text(path: Path, encoding: str) -> str:
    try:
        return path.read_text(encoding=encoding)
    except UnicodeDecodeError:
        if encoding.lower().replace("-", "") != "utf8sig":
            return path.read_text(encoding="utf-8-sig")
        raise


def _parse_issues(log: str) -> list[dict[str, str]]:
    return [
        {
            "severity": match.group("severity"),
            "message": match.group("message").strip(),
        }
        for match in LOG_ISSUE_RE.finditer(log)
    ]


def _java_status() -> dict[str, Any]:
    candidates = ["java"]
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidates.insert(0, str(Path(java_home) / "bin" / ("java.exe" if os.name == "nt" else "java")))

    for candidate in candidates:
        try:
            completed = subprocess.run(
                [candidate, "-version"],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
        except (OSError, subprocess.SubprocessError):
            continue

        output = (completed.stderr or completed.stdout).strip().splitlines()
        if completed.returncode == 0 and output:
            return {
                "ok": True,
                "command": candidate,
                "version": output[0],
            }

    return {
        "ok": False,
        "command": "java",
        "message": "Java was not found on PATH or JAVA_HOME.",
    }


def _saspy_status() -> dict[str, Any]:
    try:
        import saspy  # type: ignore
    except Exception as exc:  # pragma: no cover - depends on local environment
        return {
            "ok": False,
            "message": f"saspy import failed: {exc}",
        }

    saspy_init = Path(saspy.__file__).resolve()
    config_path = saspy_init.with_name("sascfg_personal.py")
    authinfo_name = "_authinfo" if os.name == "nt" else ".authinfo"
    authinfo_path = Path.home() / authinfo_name

    return {
        "ok": True,
        "version": getattr(saspy, "__version__", "unknown"),
        "path": str(saspy_init),
        "expected_config_path": str(config_path),
        "config_exists": config_path.exists(),
        "expected_authinfo_path": str(authinfo_path),
        "authinfo_exists": authinfo_path.exists(),
    }


def doctor(args: argparse.Namespace) -> int:
    checks = {
        "python": {
            "ok": True,
            "executable": sys.executable,
            "version": platform.python_version(),
        },
        "java": _java_status(),
        "saspy": _saspy_status(),
    }
    ok = all(check.get("ok") for check in checks.values())
    payload = {
        "ok": ok,
        "checks": checks,
    }

    if args.json:
        _json_print(payload)
    else:
        for name, check in checks.items():
            status = "OK" if check.get("ok") else "MISSING"
            print(f"{name}: {status}")
            for key, value in check.items():
                if key != "ok":
                    print(f"  {key}: {value}")

    return 1 if args.strict and not ok else 0


def _read_source(args: argparse.Namespace) -> tuple[str, str]:
    if args.file == "-":
        return "<stdin>", sys.stdin.read()

    source_path = Path(args.file).resolve()
    return str(source_path), _read_text(source_path, args.encoding)


def run_sas(args: argparse.Namespace) -> int:
    source, code = _read_source(args)

    # saspy binds its console logging to sys.stdout at import time, so point
    # stdout at stderr for the whole SAS lifecycle. Results and JSON go to the
    # real stdout, which keeps it parseable for callers.
    stdout = sys.stdout
    sys.stdout = sys.stderr
    try:
        return _run_sas(args, source, code, stdout)
    finally:
        sys.stdout = stdout


def _run_sas(args: argparse.Namespace, source: str, code: str, stdout: Any) -> int:
    try:
        import saspy  # type: ignore
    except Exception as exc:
        payload = {
            "ok": False,
            "source": source,
            "error": f"saspy import failed: {exc}",
            "hint": "Install saspy and configure SAS OnDemand for Academics before running SAS code.",
        }
        if args.json:
            _json_print(payload, stdout)
        else:
            print(payload["error"], file=sys.stderr)
            print(payload["hint"], file=sys.stderr)
        return 2

    session_kwargs: dict[str, Any] = {}
    if args.cfgname:
        session_kwargs["cfgname"] = args.cfgname

    submit_kwargs: dict[str, Any] = {}
    if args.submit_timeout is not None:
        submit_kwargs["submit_timeout"] = args.submit_timeout

    sas = None
    try:
        sas = saspy.SASsession(**session_kwargs)
        result = sas.submit(code, results=args.results, **submit_kwargs)
        log = str(result.get("LOG", ""))
        listing = str(result.get("LST", ""))
        issues = _parse_issues(log)
        errors = [issue for issue in issues if issue["severity"] == "ERROR"]
        warnings = [issue for issue in issues if issue["severity"] == "WARNING"]
        ok = not errors and (not args.fail_on_warning or not warnings)

        payload = {
            "ok": ok,
            "source": source,
            "issues": issues,
            "error_count": len(errors),
            "warning_count": len(warnings),
            "log": log,
            "listing": listing,
        }

        if args.json:
            _json_print(payload, stdout)
        else:
            if log:
                print(log, file=stdout)
            if listing:
                print(listing, file=stdout)

        return 0 if ok else 1
    except Exception as exc:
        payload = {
            "ok": False,
            "source": source,
            "error": str(exc),
            "traceback": traceback.format_exc() if args.traceback else "",
        }
        if args.json:
            _json_print(payload, stdout)
        else:
            print(f"SAS runner failed: {exc}", file=sys.stderr)
            if args.traceback:
                traceback.print_exc()
        return 2
    finally:
        if sas is not None:
            try:
                sas.endsas()
            except Exception:
                pass


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run SAS code through SASPy.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    doctor_parser = subparsers.add_parser("doctor", help="Check Python, Java, and SASPy setup.")
    doctor_parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON.")
    doctor_parser.add_argument("--strict", action="store_true", help="Return non-zero when setup is incomplete.")
    doctor_parser.set_defaults(func=doctor)

    run_parser = subparsers.add_parser("run", help="Run a SAS program file.")
    run_parser.add_argument("file", help='Path to the SAS program to run, or "-" to read code from stdin.')
    run_parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON.")
    run_parser.add_argument("--cfgname", default="", help="Optional SASPy config name, for example oda.")
    run_parser.add_argument("--encoding", default="utf-8", help="Input SAS file encoding.")
    run_parser.add_argument("--results", choices=["TEXT", "HTML"], default="TEXT", help="SASPy result format.")
    run_parser.add_argument("--fail-on-warning", action="store_true", help="Treat WARNING lines as failures.")
    run_parser.add_argument("--submit-timeout", type=float, default=None, help="Optional SASPy submit timeout in seconds.")
    run_parser.add_argument("--traceback", action="store_true", help="Include Python traceback on runner failures.")
    run_parser.set_defaults(func=run_sas)

    return parser


def _force_utf8_stdio() -> None:
    # On Windows, piped stdout defaults to the locale code page (e.g. cp932),
    # which corrupts JSON for UTF-8 consumers such as the VS Code extension.
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _force_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
