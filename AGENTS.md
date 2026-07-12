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
