# Shared SAS runner

python/sas_runner.py is the only SAS execution/log-analysis core. The CLI and VS Code call it with isolated Python (-I), strict UTF-8 stdin, and bounded execution. Python 3.10+ is required; actual tested versions are recorded in docs/VERIFICATION.md.

~~~powershell
python python/sas_runner.py doctor --json --cfgname YOUR_CONFIG
python python/sas_runner.py run programs/example.sas --json --cfgname YOUR_CONFIG
~~~

The direct entry point also launches isolated Python, preserving its exit status on Windows. Windows Job Objects tie local children to this invocation; remote SAS termination is not implied by local process termination.

JSON retains ok/source/issues/error_count/warning_count/log/listing and error/hint for failures. New fields include schema_version=1, run_id, input_sha256, sas_syscc, sas_ok, cleanup, failure_stage, timed_out. source positions are deliberately not inferred from log line numbers.

run: 0=success, 1=SAS failure, 2=runner failure. doctor: non-strict 0 even when prerequisites are missing; strict 1 for missing prerequisites; 2 for runner failure. Help is plain text. Controlled argument/read/decode/setup failures produce one JSON object. Hard OS failure may prevent Python from emitting JSON; the caller must classify that as a protocol failure.

See docs/USER_GUIDE.md and docs/SASPY_ONDEMAND_SETUP.md for supported configurations and trust boundaries.
