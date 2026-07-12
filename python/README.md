# Shared SAS Runner

This folder is the reusable execution core for VS Code, Claude Code, Codex, and
other tools.

## Check Setup

```bash
python python/sas_runner.py doctor
python python/sas_runner.py doctor --json
```

## Run SAS

```bash
python python/sas_runner.py run programs/example.sas --json
echo "proc means data=sashelp.class; run;" | python python/sas_runner.py run - --json
```

With `--json`, stdout contains only the JSON payload; SASPy connection
messages go to stderr.

The runner expects SASPy to be configured for SAS OnDemand for Academics or
another SAS 9.4 compatible target. It does not store SAS credentials.
