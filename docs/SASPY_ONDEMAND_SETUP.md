# SASPy And SAS OnDemand Setup

This project expects SASPy to be configured before running SAS code.

## Required Local Tools

- Python 3
- Java 1.8.0_162 or later
- SASPy

```bash
pip install saspy
```

## Files To Create

SASPy uses two local files:

- `sascfg_personal.py` in the SASPy install location.
- `_authinfo` on Windows or `.authinfo` on Linux/macOS in your home directory.

To find the expected `sascfg_personal.py` path:

```bash
python -c "import saspy; print(saspy.__file__.replace('__init__.py', 'sascfg_personal.py'))"
```

## Example `sascfg_personal.py`

Choose only the home region that matches your SAS OnDemand account.

```python
SAS_config_names = ["oda"]

oda = {
    "java": "java",
    "iomhost": ["odaws01-apse1.oda.sas.com", "odaws02-apse1.oda.sas.com"],
    "iomport": 8591,
    "authkey": "oda",
    "encoding": "utf-8",
}
```

For Asia Pacific Home Region 2, use:

```python
"iomhost": ["odaws01-apse1-2.oda.sas.com", "odaws02-apse1-2.oda.sas.com"]
```

## Example `_authinfo`

Do not commit this file.

```text
oda user YOUR_SAS_USERNAME_OR_EMAIL password YOUR_SAS_PASSWORD
```

## SAS ODA Encryption JARs

SAS OnDemand for Academics now requires the SAS IOM encryption JARs for
SASPy IOM connections. If you see:

```text
An exception was thrown during the encryption key exchange.
```

This project includes the three JAR files under:

```text
third_party/SAS-ODA-JarFiles
```

You can also download the same SAS IOM client encryption JAR package from the
official SAS support site:

```text
https://support.sas.com/downloads/package.htm?pid=2494
```

Copy these files into the SASPy `java/iomclient` directory:

```text
sas.rutil.jar
sas.rutil.nls.jar
sastpj.rutil.jar
```

To find the target directory on any machine, run:

```bash
python -c "import os, saspy; print(saspy.__file__.replace('__init__.py', 'java%siomclient' % os.sep))"
```

## Check

```bash
python python/sas_runner.py doctor
```

If `saspy`, Java, config, and authinfo all look correct, try:

```bash
python python/sas_runner.py run programs/example.sas --json
```
