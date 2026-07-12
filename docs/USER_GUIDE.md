# SAS Runner User Guide

This guide explains how to install and use SAS Runner for VS Code.

## What This Extension Does

SAS Runner lets you run `.sas` files from VS Code through SASPy. It uses the
same Python runner from VS Code, Claude Code, Codex, or a terminal command.

## What You Need

- VS Code
- Python 3
- Java 8 or later
- SASPy
- A working SAS target, such as SAS OnDemand for Academics
- SASPy configuration files:
  - `sascfg_personal.py`
  - `_authinfo` on Windows or `.authinfo` on Linux/macOS

SAS credentials are not stored in the extension.

## Install The VS Code Extension

Build and install the VSIX file:

```bash
npm run package
code --install-extension sas-runner-vscode-0.3.0.vsix
```

If the `code` command is not available, open VS Code and use:

1. Extensions
2. More Actions
3. Install from VSIX
4. Select `sas-runner-vscode-0.3.0.vsix`

Reload VS Code after installation.

## Configure SASPy

Install SASPy:

```bash
python -m pip install saspy
```

Create a SASPy configuration file named `sascfg_personal.py` in the SASPy
install directory. To find the expected path:

```bash
python -c "import saspy; print(saspy.__file__.replace('__init__.py', 'sascfg_personal.py'))"
```

For SAS OnDemand for Academics, a typical configuration is:

```python
SAS_config_names = ["oda"]

oda = {
    "java": "java",
    "iomhost": ["odaws01-apse1.oda.sas.com", "odaws02-apse1.oda.sas.com"],
    "iomport": 8591,
    "authkey": "oda",
    "encoding": "utf-8",
    "javaparms": ["-Dfile.encoding=UTF-8"],
}
```

`javaparms` matters on Japanese Windows: without it, the Java IOM client
emits the SAS log in the OS code page (cp932) while SASPy decodes it as
UTF-8, so Japanese log and listing text turns into mojibake.

Create your authinfo file in your home directory.

Windows:

```text
C:\Users\YOUR_NAME\_authinfo
```

Linux/macOS:

```text
~/.authinfo
```

The file format is:

```text
oda user YOUR_SAS_USERNAME_OR_EMAIL password YOUR_SAS_PASSWORD
```

## Add SAS OnDemand Encryption JARs

SAS OnDemand requires extra IOM encryption JAR files.

This project includes them here:

```text
third_party/SAS-ODA-JarFiles
```

You can also download `SAS-ODA-JarFiles.zip` from SAS Support:

```text
https://support.sas.com/downloads/package.htm?pid=2494
```

Copy these files into the SASPy `java/iomclient` directory:

```text
sas.rutil.jar
sas.rutil.nls.jar
sastpj.rutil.jar
```

To find the target directory:

```bash
python -c "import os, saspy; print(saspy.__file__.replace('__init__.py', 'java%siomclient' % os.sep))"
```

## Check Setup

From VS Code:

1. Press `Ctrl+Shift+P`
2. Run `SAS Runner: Check Setup`
3. Confirm Python, Java, and SASPy are OK

From a terminal:

```bash
node bin/sas-runner.js doctor --json
```

## Run A SAS File

From VS Code:

1. Open a `.sas` file
2. Press `Ctrl+Shift+P`
3. Run `SAS Runner: Run Current File`

You can also use the editor title button or editor context menu.

The Output panel shows:

```text
Status: OK
Errors: 0, Warnings: 0

SAS log: no ERROR/WARNING lines detected.

[SAS LISTING]
                          MEANS プロシジャ

                          分析変数 : score

 N          平均    標準偏差       最小値       最大値
 ------------------------------------------------------
 3      87.6666667       3.5118846      84.0000000      91.0000000
```

## Run Selected SAS Code

Select SAS code in the editor, then run:

```text
SAS Runner: Run Selection
```

The extension pipes the selection to the shared Python runner via stdin.

## Run Without VS Code

Agents and scripts can call the shared runner directly:

```bash
node bin/sas-runner.js run programs/example.sas --json
```

Inline code can be piped via stdin:

```bash
echo "proc means data=sashelp.class; run;" | node bin/sas-runner.js run - --json
```

Calling Python directly also works:

```bash
python python/sas_runner.py run programs/example.sas --json
```

## Run From Claude Code / Codex

Open this repo in Claude Code or Codex. Both read the instructions in
`AGENTS.md` automatically and call the same runner CLI. In Claude Code you can
also run:

```text
/run-sas programs/example.sas
```

## Settings

| Setting | Default | Description |
|---|---:|---|
| `sasRunner.pythonPath` | `python` | Python executable used to run `sas_runner.py`. |
| `sasRunner.runnerPath` | empty | Optional path to a custom `sas_runner.py`. |
| `sasRunner.results` | `TEXT` | SASPy result format, `TEXT` or `HTML`. |
| `sasRunner.failOnWarning` | `false` | Treat SAS `WARNING:` lines as failed runs. |
| `sasRunner.autoSaveBeforeRun` | `true` | Save the current file before running. |
| `sasRunner.extraArgs` | `[]` | Extra arguments passed to `sas_runner.py`. |

## Troubleshooting

### Command Does Not Appear

Reload VS Code after installing the VSIX. Confirm the file language mode is
`SAS`, not `Plain Text`.

### SASPy Cannot Connect

Run:

```bash
node bin/sas-runner.js doctor --json
```

Then check:

- Java is installed
- SASPy is installed
- `sascfg_personal.py` exists
- `_authinfo` or `.authinfo` exists
- The three SAS OnDemand encryption JAR files are present

### Encryption Key Exchange Error

If you see:

```text
An exception was thrown during the encryption key exchange.
```

Install the three SAS OnDemand encryption JAR files described above.

### ERROR Or WARNING In SAS Log

SAS Runner detects `ERROR:` and `WARNING:` lines and shows them in the Output
panel. They also appear as VS Code Problems for the active file.
