const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatProcessResult } = require('../src/shared/outputFormatter');
const { parsePayload } = require('../src/shared/runSasProcess');

test('summary retains the entire log and listing including damaged text and table separators', () => {
  const log = 'NOTE: 日本語\r\nSAS ���\r\n';
  const listing = '名称\t値\r\n------\r\n���\t3\r\n';
  const result = formatProcessResult({exitCode: 0, payload: {ok: true, source: 'test.sas', issues: [], error_count: 0, warning_count: 0, log, listing}});
  assert.ok(result.includes(log));
  assert.ok(result.includes(listing));
});

test('bundled protocol rejects noise and arbitrary JSON success objects', () => {
  assert.equal(parsePayload('noise\n{"ok":true}\n'), undefined);
  assert.equal(parsePayload('{"ok":true}'), undefined);
});

test('inconsistent counts, SYSCC, cleanup, identity and exit are rejected', () => {
  const { validatePayload, validateExit } = require('../src/shared/protocol');
  const p = { schema_version: 1, ok: true, source: 'a', log: '', listing: '', issues: [], error_count: 0, warning_count: 0,
    cleanup: { status: 'completed', local_exit_code: 0 }, run_id: 'run', input_sha256: 'a'.repeat(64), sas_syscc: 0 };
  assert.equal(validatePayload(p, { runId: 'run' }), undefined);
  for (const patch of [{ error_count: 1 }, { warning_count: -1 }, { sas_syscc: 8 }, { cleanup: { status: 'failed' } }, { run_id: 'other' }, { listing: {} }]) {
    assert.ok(validatePayload({ ...p, ...patch }, { runId: 'run' }));
  }
  assert.ok(validateExit(p, null));
  assert.ok(validateExit(p, 1));
  assert.equal(validateExit(p, 0), undefined);
});
