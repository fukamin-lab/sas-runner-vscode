@AGENTS.md

## Claude Code specifics

- Use the `/run-sas` skill to run SAS programs or inline SAS code.
- Prefer `node bin/sas-runner.js` over calling Python directly; it locates
  Python and Java on Windows automatically.
