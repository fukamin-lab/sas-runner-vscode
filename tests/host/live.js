// Explicit opt-in only: three small SAS sessions against a user-approved cfgname.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

async function runLive({ check, setting, showSource, execute, evidence }) {
  const config = process.env.SAS_RUNNER_LIVE_CONFIG;
  const python = process.env.SAS_RUNNER_LIVE_PYTHON;
  assert.ok(config && python, 'Live tests require explicit approved settings');
  await setting('pythonPath', python);
  await setting('cfgname', config);
  await setting('runnerPath', '');
  await setting('timeoutSeconds', 90);
  const runs = [];
  function record(name, result) {
    const payload = result.payload;
    fs.writeFileSync(path.join(evidence, 'live-' + name + '.json'), JSON.stringify(payload, null, 2));
    runs.push({ name, config, exitCode: result.exitCode, ok: payload?.ok, errors: payload?.error_count,
      warnings: payload?.warning_count, cleanup: payload?.cleanup, runId: payload?.run_id,
      inputHash: payload?.input_sha256, completedAt: new Date().toISOString() });
    fs.writeFileSync(path.join(evidence, 'live-runs.json'), JSON.stringify({ sessionsAttempted: runs.length, runs }, null, 2));
  }
  const code = [
    'options notes dkrocond=warn;',
    'data work.sas_runner_real;',
    '  length label $40;',
    "  label='日本語の選択'; value=42; output;",
    'run;',
    'proc print data=work.sas_runner_real noobs; run;',
    'data work.sas_runner_warning;',
    '  set work.sas_runner_real;',
    '  drop sas_runner_never_defined;',
    'run;',
  ].join('\n');
  const editor = await showSource('real-selection.sas', 'data work.must_not_execute; x=; run;\n' + code);
  editor.selection = new vscode.Selection(1, 0, 10, 4);
  const expectedHash = crypto.createHash('sha256').update(code, 'utf8').digest('hex');
  await check('real SAS selection preserves Japanese and warning is successful by default', async () => {
    const result = await execute('runSelection');
    record('selection-warning-default', result);
    assert.equal(result.exitCode, 0);
    assert.equal(result.payload.ok, true);
    assert.ok(result.payload.warning_count > 0, 'Require an actual SAS warning');
    assert.equal(result.payload.error_count, 0);
    assert.equal(result.payload.input_sha256, expectedHash);
    assert.match(result.payload.listing, /日本語の選択/);
    assert.match(result.payload.listing, /\b42\b/);
    assert.equal(result.payload.cleanup.local_exit_code, 0);
  });
  await check('same real SAS warning fails when failOnWarning is enabled', async () => {
    await setting('failOnWarning', true);
    const result = await execute('runSelection');
    record('selection-warning-strict', result);
    assert.equal(result.exitCode, 1);
    assert.equal(result.payload.ok, false);
    assert.ok(result.payload.warning_count > 0);
    assert.equal(result.payload.error_count, 0);
    assert.equal(result.payload.input_sha256, expectedHash);
    await setting('failOnWarning', false);
  });
  await check('real SAS syntax error produces source diagnostics and an unchanged raw log', async () => {
    const source = await showSource('real-error.sas', 'data work.intentional_error;\n x=;\nrun;\n');
    const result = await execute('runFile');
    record('syntax-error', result);
    assert.equal(result.exitCode, 1);
    assert.equal(result.payload.ok, false);
    assert.ok(result.payload.error_count > 0);
    assert.ok(vscode.languages.getDiagnostics(source.document.uri).some(d => d.severity === vscode.DiagnosticSeverity.Error));
    await execute('showLog');
    assert.equal(vscode.window.activeTextEditor.document.getText(), result.payload.log);
  });
}
module.exports = { runLive };
