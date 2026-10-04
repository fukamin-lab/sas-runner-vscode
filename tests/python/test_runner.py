"""Offline regression tests. All SAS sessions here are fake, never a SAS service."""
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
import types
from unittest.mock import patch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("sas_runner", ROOT / "python/sas_runner.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class RegressionTests(unittest.TestCase):
    def test_numbered_and_multiline_diagnostics(self):
        log = '1 data x; /* ERROR: echoed */\r\n  ERROR 22-322: Syntax error.\r\n       日本語の詳細\r\nWARNING 1-2: Warning.\r\nNOTE: done\r\n'
        issues = runner._parse_issues(log)
        self.assertEqual([i['severity'] for i in issues], ['ERROR', 'WARNING'])
        self.assertIn('日本語の詳細', issues[0]['message'])

    def test_source_echo_is_not_diagnostic(self):
        self.assertEqual(runner._parse_issues('1 put "ERROR: text";\n2 /* WARNING: text */\nNOTE: ERROR count'), [])

    def test_utf8_bom_removed_without_guessing(self):
        with tempfile.TemporaryDirectory(prefix='sas-runner-test-') as temp:
            file = Path(temp) / '日本語.sas'
            file.write_bytes(b'\xef\xbb\xbfdata x; run;')
            self.assertEqual(runner._read_text(file, 'utf-8'), 'data x; run;')

    def test_missing_source_has_one_json_and_exit_2(self):
        result = subprocess.run([sys.executable, str(ROOT / 'python/sas_runner.py'), 'run', str(ROOT / 'tests/absent.sas'), '--json'], capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 2)
        payload = json.loads(result.stdout.decode('utf-8'))
        self.assertIs(payload['ok'], False)
        self.assertEqual(payload['failure_stage'], 'input')

    def test_invalid_arguments_have_json(self):
        result = subprocess.run([sys.executable, str(ROOT / 'python/sas_runner.py'), 'run', '--json'], capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 2)
        self.assertIs(json.loads(result.stdout.decode('utf-8'))['ok'], False)

    def test_explicit_cp932_and_decode_failure(self):
        with tempfile.TemporaryDirectory(prefix='sas-runner-test-') as temp:
            file = Path(temp) / '入力.sas'
            text = "data x; label='日本語'; run;\r\n"
            file.write_bytes(text.encode('cp932'))
            self.assertEqual(runner._read_text(file, 'cp932'), text)
            with self.assertRaises(UnicodeDecodeError):
                runner._read_text(file, 'utf-8')

    def test_empty_invalid_utf8_and_directory_are_input_failures(self):
        for data in (b'', b' \n', b'\xff'):
            result = subprocess.run([sys.executable, '-I', str(ROOT / 'python/sas_runner.py'), 'run', '-', '--json'], input=data, capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)['failure_stage'], 'input')
        result = subprocess.run([sys.executable, '-I', str(ROOT / 'python/sas_runner.py'), 'run', str(ROOT), '--json'], capture_output=True, timeout=15)
        self.assertEqual(json.loads(result.stdout)['failure_stage'], 'input')

    def test_cwd_and_pythonpath_modules_are_not_imported(self):
        with tempfile.TemporaryDirectory(prefix='sas-runner-import-') as temp:
            folder = Path(temp)
            for name in ('saspy.py', 'json.py', 'sascfg_personal.py'):
                (folder / name).write_text("raise RuntimeError('UNTRUSTED_MODULE_EXECUTED')", encoding='utf-8')
            import os
            result = subprocess.run([sys.executable, str(ROOT / 'python/sas_runner.py'), 'doctor', '--json'], cwd=folder,
                env={**os.environ, 'PYTHONPATH': temp}, capture_output=True, timeout=20)
            self.assertNotIn(b'UNTRUSTED_MODULE_EXECUTED', result.stdout + result.stderr)
            self.assertIn('checks', json.loads(result.stdout))

    def test_config_constant_references_and_missing_name(self):
        with tempfile.TemporaryDirectory(prefix='sas-runner-config-') as temp:
            file = Path(temp) / 'config.py'
            file.write_text("SAS_config_names=['one','two']\njava_path='java'\none={'java':java_path,'sspi':True}\ntwo={'java':java_path}\n", encoding='utf-8')
            args = types.SimpleNamespace(cfgfile=str(file), cfgname='one')
            check, config = runner._configuration(args, None)
            self.assertTrue(check['ok'])
            self.assertEqual(config['java'], 'java')
            args.cfgname = ''
            self.assertFalse(runner._configuration(args, None)[0]['ok'])
            args.cfgname = 'absent'
            self.assertFalse(runner._configuration(args, None)[0]['ok'])
            file.write_text("raise RuntimeError('DO_NOT_EXECUTE')", encoding='utf-8')
            self.assertFalse(runner._configuration(args, None)[0]['ok'])

    def test_iwa_does_not_require_authinfo(self):
        self.assertTrue(runner._auth_status({'sspi': True})['ok'])

    def test_japanese_diagnostics_and_continuation_boundary(self):
        issues = runner._parse_issues(' エラー 22-322: 日本語\n    詳細\n42 source echo;\n 警告: 注意\nNOTE: normal')
        self.assertEqual([i['severity'] for i in issues], ['ERROR', 'WARNING'])
        self.assertNotIn('source echo', issues[0]['message'])


class LifecycleTests(unittest.TestCase):
    def execute(self, log='NOTE: done', listing='日本語\r\n', status='0', fail_warning=False, failure=None):
        args = runner.build_parser().parse_args(['run', '-', '--json'])
        args.run_id = 'fixture-run'
        args.fail_on_warning = fail_warning
        session = types.SimpleNamespace()
        def submit(*a, **kw):
            if failure == 'submit':
                raise RuntimeError('secret-value-must-not-be-in-summary')
            return {'LOG': log, 'LST': listing}
        def endsas():
            session.closed = failure != 'swallowed_cleanup'
            if failure == 'cleanup':
                raise RuntimeError('secret-value-must-not-be-in-summary')
        session.submit, session.symget, session.endsas = submit, lambda name: status, endsas
        session.closed = False
        session._io = types.SimpleNamespace(pid=types.SimpleNamespace(poll=lambda: 0 if session.closed else None))
        def connect(**kwargs):
            self.assertFalse(kwargs['prompt'])
            if failure == 'connection':
                raise RuntimeError('secret-value-must-not-be-in-summary')
            return session
        fake = types.SimpleNamespace(SASsession=connect)
        checks = {'configuration': {'ok': True, 'path': 'FAKE', 'name': 'FAKE'}}
        with patch.dict(sys.modules, {'saspy': fake}), patch.object(runner, '_setup', return_value=(checks, {})):
            payload, code = runner._execute(args, 'fixture.sas', 'data x; run;')
        return payload, code, session

    def test_success_preserves_source_results_and_closes(self):
        p, code, session = self.execute()
        self.assertTrue(p['ok'])
        self.assertEqual(code, 0)
        self.assertEqual(p['listing'], '日本語\r\n')
        self.assertTrue(session.closed)
        self.assertEqual(p['cleanup']['status'], 'completed')

    def test_errors_warnings_and_syscc(self):
        for log, status, strict, code in [('ERROR 22-322: bad', '8', False, 1), ('WARNING: test', '4', False, 0), ('WARNING: test', '4', True, 1), ('unrecognised diagnostic language', '8', False, 1)]:
            with self.subTest(log=log, strict=strict):
                p, actual, _ = self.execute(log=log, status=status, fail_warning=strict)
                self.assertEqual(actual, code)
                self.assertEqual(p['ok'], code == 0)

    def test_lifecycle_failures_do_not_leak_exception_text(self):
        for stage in ['connection', 'submit', 'cleanup']:
            p, code, session = self.execute(failure=stage)
            self.assertEqual(code, 2)
            self.assertFalse(p['ok'])
            self.assertEqual(p['failure_stage'], stage)
            self.assertNotIn('secret-value', json.dumps(p))
            if stage != 'connection':
                self.assertTrue(session.closed)
            if stage == 'cleanup':
                self.assertTrue(p['sas_ok'])
                self.assertEqual(p['cleanup']['remote_stop'], 'unknown')

    def test_unsupported_log_or_missing_status_is_failure(self):
        for kwargs in [{'log': '<pre>ERROR: bad</pre>'}, {'status': ''}, {'log': None}]:
            p, code, session = self.execute(**kwargs)
            self.assertEqual(code, 2)
            self.assertEqual(p['failure_stage'], 'parse')
            self.assertTrue(session.closed)

    def test_swallowed_saspy_cleanup_failure_is_not_success(self):
        p, code, _ = self.execute(failure='swallowed_cleanup')
        self.assertEqual(code, 2)
        self.assertFalse(p['ok'])
        self.assertTrue(p['sas_ok'])
        self.assertEqual(p['cleanup']['remote_stop'], 'unknown')

    def test_subprocess_fake_stdin_utf8_json_once(self):
        result = subprocess.run([sys.executable, '-I', str(ROOT / 'tests/fixtures/fake_runner.py'), 'run', '-', '--json'],
            input="data x; label='日本語'; run;".encode('utf-8'), capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        p = json.loads(result.stdout)
        self.assertIn('日本語', p['listing'])
        self.assertEqual(p['cleanup']['status'], 'completed')

    def test_direct_python_timeout_has_one_failure(self):
        result = subprocess.run([sys.executable, '-I', str(ROOT / 'tests/fixtures/fake_runner.py'), 'run', '-', '--json', '--timeout', '0.2'],
            input=b'FAKE_SLOW', capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 2)
        p = json.loads(result.stdout)
        self.assertTrue(p['timed_out'])
        self.assertEqual(p['cleanup']['remote_stop'], 'unknown')


if __name__ == '__main__':
    unittest.main()
