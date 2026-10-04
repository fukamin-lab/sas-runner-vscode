"""Synthetic SASPy adapter for Extension Host/process tests. NEVER connects to SAS."""
import importlib.util
import sys
import time
import types
from pathlib import Path

root = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("runner", root / "python/sas_runner.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class FakeSession:
    def __init__(self, **kwargs):
        self.sascfg = types.SimpleNamespace(colorLOG=True)
        self.code = ""
        self.closed = False
        self._io = types.SimpleNamespace(pid=types.SimpleNamespace(poll=lambda: 0 if self.closed else None))
    def submit(self, code, **kwargs):
        self.code = code
        if 'FAKE_SLOW' in code:
            time.sleep(3)
        if 'FAKE_SUBMIT_FAIL' in code:
            raise RuntimeError('synthetic failure')
        if 'FAKE_BAD_RESULT' in code:
            return {'LOG': 123}
        if 'FAKE_HTML_LOG' in code:
            return {'LOG': '<pre>ERROR: synthetic</pre>', 'LST': ''}
        log = 'NOTE: FAKE SASPy fixture — SAS未接続\n'
        if 'FAKE_ERROR' in code:
            log += 'ERROR 22-322: Synthetic syntax error.\n'
        if 'FAKE_WARNING' in code:
            log += 'WARNING: Synthetic warning.\n'
        listing = 'FAKE結果\n名称\t値\n日本語\t42\n-----\n���\n'
        if kwargs.get('results') == 'HTML':
            listing = '<script>globalThis.SAS_UNSAFE_HTML = true</script><img src="https://example.invalid/blocked"><a href="command:workbench.action.closeWindow">unsafe</a>'
        return {'LOG': log, 'LST': listing}
    def symget(self, name):
        return '8' if 'FAKE_ERROR' in self.code else '4' if 'FAKE_WARNING' in self.code else '0'
    def endsas(self):
        if 'FAKE_CLEANUP_FAIL' in self.code:
            raise RuntimeError('synthetic cleanup failure')
        if 'FAKE_SWALLOWED_CLEANUP' not in self.code:
            self.closed = True


sys.modules['saspy'] = types.SimpleNamespace(SASsession=FakeSession)
runner._setup = lambda args: ({'configuration': {'ok': True, 'path': 'FAKE', 'name': 'FAKE'}}, {})
raise SystemExit(runner.main())
