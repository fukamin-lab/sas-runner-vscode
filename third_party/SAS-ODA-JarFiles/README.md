# SAS OnDemand JAR Files

This folder contains the SAS OnDemand for Academics IOM client JAR files used
by SASPy:

- `sas.rutil.jar`
- `sas.rutil.nls.jar`
- `sastpj.rutil.jar`

These files must be copied into the SASPy `java/iomclient` directory on each
machine that connects to SAS OnDemand through SASPy.

To find the target directory:

```bash
python -c "import os, saspy; print(saspy.__file__.replace('__init__.py', 'java%siomclient' % os.sep))"
```

Official SAS download page:

```text
https://support.sas.com/downloads/package.htm?pid=2494
```
