---
name: run-sas
description: Run a SAS program file or inline SAS code through the shared SASPy runner and report the results. Use when the user asks to run, execute, or test SAS code in this repo.
---

# Run SAS

Execute SAS code via the shared runner and summarize the outcome for the user.

## Steps

1. Determine the target from the arguments or conversation:
   - A `.sas` file path → run it directly.
   - Inline SAS code (or code the user just wrote/edited in chat) → write it
     to a scratchpad `.sas` file, or pipe it via stdin.
2. Run it:

   ```bash
   node bin/sas-runner.js run <file.sas> --json
   ```

   or for inline code:

   ```bash
   node bin/sas-runner.js run - --json   # code on stdin
   ```

   Allow up to 3 minutes; each run opens a fresh SAS OnDemand session.
3. Parse the JSON from stdout and report:
   - `ok: true` → say the run succeeded and show the relevant part of
     `listing` (the results). Skip the log unless the user asked for it.
   - `ok: false` with `issues` → quote each `ERROR:`/`WARNING:` message and
     the surrounding lines from `log`, then propose a fix.
   - `error` present (no session) → a setup problem. Run
     `node bin/sas-runner.js doctor --json` and report which check failed.

## Notes

- Exit codes: 0 = success, 1 = SAS errors, 2 = runner/setup failure.
- Batch related SAS steps into one run; sessions are expensive (~10-20 s).
- SAS OnDemand cannot read local file paths; embed data with `datalines` or
  use files already on the SAS server.
