# SAS Runner for VS Code

Run SAS programs from VS Code through a shared SASPy-based runner.

This project is intentionally split into two layers:

- `python/sas_runner.py`: reusable execution core for VS Code, Claude Code, Codex, and scripts.
- `src/extension.js`: thin VS Code UI layer that calls the shared runner.

The extension does not include SAS itself. It expects an existing SAS target,
such as SAS OnDemand for Academics configured through SASPy.

## Features

- Run the current `.sas` file from VS Code.
- Run only the current selection (sent via stdin, no temp files).
- Show a compact run summary and cleaned results in a dedicated output channel.
- Detect `ERROR:` and `WARNING:` lines.
- Run a setup check for Python, Java, SASPy, `sascfg_personal.py`, and authinfo.
- Reuse the same runner from Claude Code, Codex, or any tool that can run a shell command.

## Architecture

```mermaid
flowchart TD
  A["VS Code Extension"] --> B["python/sas_runner.py"]
  C["Claude Code"] --> B
  D["Codex / other agents"] --> B
  B --> E["SASPy"]
  E --> F["SAS OnDemand / SAS 9.4"]
```

## Setup

For a step-by-step installation and usage walkthrough, see `docs/USER_GUIDE.md`.

Install Python dependencies:

```bash
pip install saspy
```

Install Java 1.8.0_162 or later.

Configure SASPy for SAS OnDemand for Academics:

- Create `sascfg_personal.py` in the SASPy install location.
- Create `_authinfo` on Windows or `.authinfo` on Linux/macOS in your home directory.
- Copy the bundled SAS OnDemand JAR files from
  `third_party/SAS-ODA-JarFiles` into the SASPy `java/iomclient` directory.
- Do not store credentials in this repository or in VS Code settings.

Check local readiness:

```bash
python python/sas_runner.py doctor
```

## Run Without VS Code

Run a file:

```bash
node bin/sas-runner.js run programs/example.sas --json
```

Run inline code via stdin:

```bash
echo "proc means data=sashelp.class; run;" | node bin/sas-runner.js run - --json
```

`python python/sas_runner.py ...` works the same way if you prefer to skip the
Node wrapper. Optional flags:

```bash
node bin/sas-runner.js run programs/example.sas --json --cfgname oda --fail-on-warning
```

With `--json`, stdout is pure JSON and SASPy connection messages go to stderr.

## Run From Claude Code / Codex

Agent instructions live in `AGENTS.md` (Codex reads it directly; `CLAUDE.md`
imports it for Claude Code). In Claude Code you can also use the bundled
`/run-sas` skill:

```text
/run-sas programs/example.sas
```

Both agents call the same runner CLI shown above and parse its JSON output.

## Run In VS Code

Compile and verify:

```bash
npm run check
```

Install the packaged VSIX or open this folder in VS Code, press `F5`, and use
one of these commands:

- `SAS Runner: Run Current File`
- `SAS Runner: Run Selection`
- `SAS Runner: Check Setup`

## Package A Local VSIX

```bash
npm run package
```

Then install the generated `.vsix` from VS Code:

```bash
code --install-extension sas-runner-vscode-0.3.0.vsix
```

## Settings

| Setting | Purpose |
|---|---|
| `sasRunner.pythonPath` | Python executable used by the extension |
| `sasRunner.runnerPath` | Optional override path to `sas_runner.py` |
| `sasRunner.results` | `TEXT` or `HTML` SASPy output |
| `sasRunner.failOnWarning` | Treat `WARNING:` lines as failed runs |
| `sasRunner.autoSaveBeforeRun` | Save the current file before running |
| `sasRunner.extraArgs` | Extra arguments passed to the runner |

## Design Notes

- VS Code should remain a thin client.
- SAS execution behavior belongs in `python/sas_runner.py`.
- Claude Code, Codex, and other agents should call the same runner directly.
- Credentials must stay outside this repository.
- Large data workflows should be staged explicitly because SAS OnDemand cannot read local PC paths directly.

## Current Limitations

- Diagnostics are file-level because SAS logs do not always provide reliable source line mapping.
- The runner requires SASPy configuration before it can execute SAS.
- This project does not package Java, SASPy, or SAS credentials.
- The SAS OnDemand JAR files are included only as setup assets; SASPy still
  needs them copied into its own `java/iomclient` directory.
- SAS OnDemand resource limits still apply.
