function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }

function validatePayload(p, { command = 'run', failOnWarning = false, runId, requireSchema = false } = {}) {
  if (!object(p) || typeof p.ok !== 'boolean') return 'ok must be boolean';
  if (requireSchema && p.schema_version !== 1) return 'bundled runner schema_version is required';
  if (p.schema_version !== undefined && p.schema_version !== 1) return 'unsupported schema_version';
  for (const key of ['source', 'log', 'listing', 'run_id', 'input_sha256']) if (p[key] !== undefined && typeof p[key] !== 'string') return 'invalid ' + key;
  if (p.cleanup !== undefined && (!object(p.cleanup) || !['completed', 'not_started', 'failed', 'unknown'].includes(p.cleanup.status))) return 'invalid cleanup';
  if (runId && p.run_id !== undefined && p.run_id !== runId) return 'run ID mismatch';
  if (p.error !== undefined) {
    if (p.ok || typeof p.error !== 'string' || !p.error || (p.hint !== undefined && typeof p.hint !== 'string')) return 'invalid runner failure';
    return undefined;
  }
  if (command === 'doctor') {
    if (!object(p.checks) || !Object.keys(p.checks).length || !Object.values(p.checks).every(c => object(c) && typeof c.ok === 'boolean')) return 'invalid doctor checks';
    if (p.ok !== Object.values(p.checks).every(c => c.ok)) return 'doctor ok contradicts checks';
    return undefined;
  }
  if (typeof p.source !== 'string' || typeof p.log !== 'string' || typeof p.listing !== 'string' || !Array.isArray(p.issues)) return 'missing run fields';
  if (!p.issues.every(i => object(i) && ['ERROR', 'WARNING'].includes(i.severity) && typeof i.message === 'string')) return 'invalid issues';
  if (![p.error_count, p.warning_count].every(n => Number.isInteger(n) && n >= 0)) return 'invalid issue counts';
  if (p.error_count !== p.issues.filter(i => i.severity === 'ERROR').length || p.warning_count !== p.issues.filter(i => i.severity === 'WARNING').length) return 'issue counts contradict issues';
  if (p.ok !== (p.error_count === 0 && (!failOnWarning || p.warning_count === 0))) return 'ok contradicts issues';
  if (p.cleanup && p.cleanup.status !== 'completed') return 'incomplete cleanup without runner failure';
  if (p.schema_version === 1) {
    if (!p.run_id || !/^[0-9a-f]{64}$/.test(p.input_sha256 || '') || p.cleanup?.status !== 'completed' || p.cleanup.local_exit_code !== 0) return 'missing run identity or verified local cleanup';
    if (!Number.isInteger(p.sas_syscc) || p.sas_syscc < 0 || (p.sas_syscc > 4 && p.error_count === 0) || (p.sas_syscc === 4 && p.warning_count === 0)) return 'SAS status contradicts diagnostics';
  }
  if (runId && p.schema_version === 1 && p.run_id !== runId) return 'run ID mismatch';
  return undefined;
}

function parsePayload(stdout, options = {}) {
  try {
    const payload = JSON.parse(stdout.trim());
    return validatePayload(payload, options) ? undefined : payload;
  } catch { return undefined; }
}

function validateExit(payload, exitCode, options = {}) {
  const expected = payload.error ? 2 : options.command === 'doctor'
    ? (options.strict && !payload.ok ? 1 : 0) : (payload.ok ? 0 : 1);
  return exitCode === expected ? undefined : '終了コードと結果JSONが一致しません。';
}

function failure(stage, error, extra = {}) {
  return { schema_version: 1, ok: false, failure_stage: stage, error,
    hint: 'SAS Runnerの詳細を確認してください。自動再実行は行いません。', ...extra };
}

module.exports = { parsePayload, validatePayload, validateExit, failure };
