<!-- FUKAMIN_CONTEXT_ANCHOR: 1 -->
## Fukamin context anchor (v1)

このProjectを直接workspaceとして開始した場合も、このProjectの内容に依存する最初の読取り・書込み・tool実行前に次を行う。

1. real parentを上へ辿り、reparse pointを経由せず最初の`FUKAMIN_WORKSPACE.json`を読む。
2. 見つからない場合だけ、Git worktreeなら`git rev-parse --path-format=absolute --git-common-dir`のreal parentから同じmarkerを探す。それでも見つからない場合だけ、`C:\dev\fukamin\FUKAMIN_WORKSPACE.json`をlegacy-exception候補として読む。
3. workspaceIdが`e28ba04a-3bfb-4c34-a74a-940458fb65d4`と一致し、rootの`PROJECT_ID.json`のprojectIdが`company\registry\workspace-project-locations.v1.json`の一意な`entityKind=project` entryと一致することを確認する。
4. 通常ProjectはcurrentRelativeRootと実rootが一致することを確認する。legacy fallbackは、そのentryが`move_exception`かつmarkerのlegacySourceRoot、legacySourceExceptions、currentAbsolutePathと実rootがすべて一致する場合だけ許可する。
5. workspace rootの`AGENTS.md`、`company\governance\AGENTS.md`、entryのowningUnitに対応する`<unit>\AGENTS.md`、その後このProject固有entrypointと正本を読む。Git worktreeではcanonical rootとobserved rootのgit common dirもreal pathで一致させる。

marker、identity、location、owning unit、common dirのいずれかが欠落・競合・不一致なら、このProjectに依存する作業を始める前に停止する。既存のProject固有規則はこのanchorにより置換されない。
<!-- /FUKAMIN_CONTEXT_ANCHOR -->

# SAS Runner — Agent Guide

This repo runs SAS programs through a shared SASPy-based runner. Coding agents
(Claude Code, Codex, etc.) should use the CLI below instead of reimplementing
SAS execution.

## Run SAS

Run a `.sas` file:

```bash
node bin/sas-runner.js run path/to/program.sas --json
```

Run inline SAS code via stdin:

```bash
echo "proc means data=sashelp.class; run;" | node bin/sas-runner.js run - --json
```

Python can be called directly if Node is unavailable:

```bash
python python/sas_runner.py run path/to/program.sas --json
```

Notes:

- Always pass `--json` when a program (not a human) reads the output.
- stdout is pure JSON; SASPy connection chatter goes to stderr.
- Exit codes: `0` = success, `1` = SAS ERROR (or WARNING with
  `--fail-on-warning`), `2` = runner/setup failure.
- Each invocation opens and closes one SAS OnDemand session (~10-20 s
  overhead). Batch related steps into one submission instead of many small
  runs.
- SAS OnDemand cannot read local PC paths. Upload data explicitly (e.g.
  `datalines`, or `proc import` from files already on the SAS server).

## JSON result contract

```json
{
  "ok": true,
  "source": "C:\\path\\to\\program.sas",
  "issues": [{ "severity": "ERROR", "message": "..." }],
  "error_count": 0,
  "warning_count": 0,
  "log": "full SAS log",
  "listing": "text results"
}
```

Runner failures instead return `{ "ok": false, "error": "...", "hint": "..." }`.

Read `ok`, then `issues` for what went wrong, then `listing` for results.
Quote `ERROR:` lines from `log` when reporting failures.

## Check setup

```bash
node bin/sas-runner.js doctor --json
```

Verifies Python, Java, SASPy, `sascfg_personal.py`, and authinfo. Run this
first when a SAS run fails with a connection or import error.

## Repo layout

| Path | Role |
|---|---|
| `python/sas_runner.py` | Execution core: SASPy session, log parsing, JSON contract |
| `bin/sas-runner.js` | CLI wrapper: finds Python/Java on Windows, forwards args |
| `src/` | VS Code extension (thin UI over the same runner) |
| `docs/` | Architecture and user setup guides |

## Development rules

- SAS execution behavior belongs in `python/sas_runner.py`; keep the VS Code
  layer thin.
- Never commit or log SAS credentials. They live in `_authinfo` /
  `.authinfo` and `sascfg_personal.py` outside this repo.
- Verify changes with `npm run check` (syntax check + unit tests + doctor).
