# SAS Runner architecture

- python/sas_runner.py owns source decoding, safe configuration selection, doctor, SASPy session lifecycle, diagnostic parsing, SYSCC and JSON/exit contracts.
- src/shared/environment.js resolves the common child environment and Python candidates.
- src/shared/runSasProcess.js owns spawning, UTF-8 transport, byte/time limits, cancellation and settlement. It never implements SAS itself.
- src/shared/protocol.js validates result types, issue counts and exit status. Empty/noisy/partial output is failure.
- bin/sas-runner.js provides the CLI over the same process layer.
- src/extension.js only registers commands; runController.js owns window state, snapshots, bounded memory and standard VS Code UI.

Each job opens and closes one independent SAS session. A window reserves a single operation before any asynchronous save/confirmation. Editing/closing a document clears its diagnostics and invalidates in-flight source correspondence. Switching tabs does not change the execution target.

Windows: Python owns a kill-on-close Job Object, so Java children cannot silently survive normal Python exit. Node stops only the PID tree it started, with a bounded taskkill request. A stopped local process is never evidence of a stopped remote SAS job. The Java process handle is captured before endsas, since SASPy can swallow errors and clear its handle. Full success requires endsas to return and the captured process to report exit code 0; remote termination is not independently verified. Cleanup errors invalidate full success while preserving the SAS result.

Trust: execution and doctor reject untrusted workspaces at the command boundary. Remote/virtual/unsupported desktop platforms are rejected. Python isolated mode excludes CWD/PYTHONPATH/user site. Literal configuration inspection does not execute configuration code. cfgfile is explicitly supplied to SASPy after inspection.

Results: strict TEXT log plus SAS SYSCC; English/Japanese and numbered diagnostics. HTML listing is inert plaintext. Raw strings are never cleaned or filtered. Memory history is limited to three results; transport to 16 MiB total stdout/stderr and input to 8 MiB. UI summary truncation is explicit and links to full retained content.

Offline tests use fake SASPy or OS child processes and are separate from real SAS tests. Extension Host tests load the VSIX installation in isolated profiles. No runtime dependencies, telemetry, external dashboard, permanent session, AI provider or automatic upload is added.
