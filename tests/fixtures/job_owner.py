"""Local child lifetime fixture, no SAS, network, user configuration, or credentials."""
import importlib.util
import subprocess
import sys
from pathlib import Path
spec = importlib.util.spec_from_file_location('runner', Path(__file__).resolve().parents[2] / 'python/sas_runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
runner._own_process_tree()
child = subprocess.Popen([sys.executable, '-I', '-c', 'import time; time.sleep(60)'])
print(child.pid, flush=True)
raise SystemExit(int(sys.argv[1]))
