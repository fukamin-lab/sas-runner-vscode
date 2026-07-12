# Architecture

## Goal

Avoid double development between VS Code, Claude Code, Codex, and future
agentic IDEs.

The durable contract is the Python runner:

```bash
python python/sas_runner.py doctor --json
python python/sas_runner.py run path/to/program.sas --json
echo "proc print data=sashelp.class; run;" | python python/sas_runner.py run - --json
```

Anything that can run a shell command can integrate with this project.

With `--json`, stdout carries only the JSON payload; SASPy connection chatter
is routed to stderr. The runner also forces UTF-8 on stdout/stderr so JSON
survives Windows locale code pages (e.g. cp932).

## Boundaries

| Layer | Owns | Does Not Own |
|---|---|---|
| `python/sas_runner.py` | SASPy session, SAS submit, log parsing, JSON result contract | VS Code UI |
| VS Code extension | Commands, compact output panel rendering, diagnostics | SAS execution rules |
| Claude Code / Codex | Calling the runner and reading JSON (see `AGENTS.md`) | Duplicate SAS execution implementation |

## JSON Contract

Successful or failed SAS submissions return:

```json
{
  "ok": false,
  "source": "/path/to/program.sas",
  "issues": [
    {
      "severity": "ERROR",
      "message": "Example SAS error"
    }
  ],
  "error_count": 1,
  "warning_count": 0,
  "log": "...",
  "listing": "..."
}
```

Runner failures return:

```json
{
  "ok": false,
  "source": "/path/to/program.sas",
  "error": "saspy import failed: ...",
  "hint": "Install saspy and configure SAS OnDemand for Academics before running SAS code."
}
```

## Extension Points

Likely next additions:

- More precise SAS log-to-line mapping.
- Workspace task provider for `.sas` files.
- A data upload helper for SAS OnDemand.
- Macro library path conventions.
- A test command that runs every `.sas` file under `tests/`.
- A webview for HTML ODS output.
- SecretStorage-backed setup assistant, if we decide not to rely solely on `_authinfo`.

## Extension Module Layout

| Module | Purpose |
|---|---|
| `src/extension.js` | Registers commands and coordinates VS Code UI actions. |
| `src/settings.js` | Reads extension settings and resolves workspace CWD. |
| `src/diagnostics.js` | Converts runner issues into VS Code diagnostics. |
| `src/shared/runSasProcess.js` | Spawns Python (file or stdin code) and parses the JSON payload. |
| `src/shared/outputFormatter.js` | Produces compact, readable Output panel text. |

Selection runs are piped to the runner via stdin (`run -`); no temp files are
created.

## User Documentation

End-user setup and usage steps live in `docs/USER_GUIDE.md`. Keep this
architecture document focused on design boundaries and integration contracts.

## Agent Integration

Claude Code and Codex read `AGENTS.md` at the repo root (Claude Code via the
`CLAUDE.md` import). Both use the runner as a black-box command:

```bash
node bin/sas-runner.js run programs/example.sas --json
```

Then parse:

- `ok`
- `issues`
- `log`
- `listing`

No VS Code API should be required. Claude Code additionally ships a
`/run-sas` skill in `.claude/skills/run-sas/`.
