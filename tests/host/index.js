const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = process.env.SAS_RUNNER_TEST_ROOT;
const repo = process.env.SAS_RUNNER_TEST_REPO;
const evidence = process.env.SAS_RUNNER_TEST_EVIDENCE;
const mode = process.env.SAS_RUNNER_TEST_MODE;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const execute = name => vscode.commands.executeCommand('sasRunner.' + name);
const records = [];

async function check(name, action) {
  try { await action(); records.push({ name, status: 'PASS' }); }
  catch (error) { records.push({ name, status: 'FAIL', error: error.stack }); throw error; }
}
async function setting(name, value) {
  await vscode.workspace.getConfiguration('sasRunner').update(name, value, vscode.ConfigurationTarget.Global);
}
async function showSource(name, code) {
  const file = path.join(root, name);
  fs.writeFileSync(file, code, 'utf8');
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  return vscode.window.showTextDocument(doc, { preview: false });
}
async function demoPause(phase) {
  fs.writeFileSync(path.join(evidence, 'demo-state.json'), JSON.stringify({ phase, mode, observedByTest: true }));
  const signal = path.join(root, 'continue-' + phase);
  const deadline = Date.now() + 180000;
  while (!fs.existsSync(signal) && Date.now() < deadline) await delay(250);
  if (!fs.existsSync(signal)) throw new Error('Demo capture deadline: ' + phase);
}

async function run() {
  let ok = false;
  const extension = vscode.extensions.getExtension('local-dev.sas-runner-vscode');
  try {
    await check('VSIX installation and activation', async () => {
      assert.ok(extension);
      assert.equal(extension.packageJSON.version, '0.4.0');
      assert.ok(extension.extensionPath.toLowerCase().startsWith(path.join(root, 'extensions').toLowerCase()));
      await extension.activate();
      assert.equal(extension.isActive, true);
      const commands = await vscode.commands.getCommands(true);
      for (const name of ['runFile', 'runSelection', 'doctor', 'stop', 'showLog', 'showResults', 'openSettings']) assert.ok(commands.includes('sasRunner.' + name));
      assert.ok(fs.existsSync(path.join(extension.extensionPath, 'python/sas_runner.py')));
    });
    if (mode === 'untrusted') {
      await check('actual multi-root settings follow each Japanese/space document URI', async () => {
        assert.equal(vscode.workspace.workspaceFolders.length, 2);
        const { getSettings } = require(path.join(extension.extensionPath, 'src/settings.js'));
        const resources = vscode.workspace.workspaceFolders.map(folder => vscode.Uri.joinPath(folder.uri, '日本語 source.sas'));
        const settings = resources.map(uri => getSettings({ extensionPath: extension.extensionPath }, uri));
        assert.equal(settings[0].results, 'TEXT');
        assert.equal(settings[1].results, 'HTML');
        assert.equal(settings[0].failOnWarning, false);
        assert.equal(settings[1].failOnWarning, true);
      });
      await check('actual Restricted Mode rejects direct execution and doctor', async () => {
        assert.equal(vscode.workspace.isTrusted, false, 'The fixture must actually be untrusted');
        assert.equal((await execute('runFile')).rejected, true);
        assert.equal((await execute('doctor')).rejected, true);
      });
      ok = true;
      return;
    }
    await check('trusted empty-window baseline', async () => assert.equal(vscode.workspace.isTrusted, true));
    await setting('runnerPath', '');
    await setting('pythonPath', undefined);
    await check('installed bundled runner resolves and doctor does not connect', async () => {
      const result = await execute('doctor');
      assert.equal(result.exitCode, 0, JSON.stringify(result));
      assert.equal(result.payload.connection.status, 'not_tested');
      assert.ok(result.payload.checks.python.executable);
    });
    if (mode === 'restart') { ok = true; return; }
    if (mode === 'live') {
      await require('./live').runLive({ check, setting, showSource, execute, evidence });
      ok = true;
      return;
    }
    await check('missing Python reports a machine-readable setup failure', async () => {
      await setting('pythonPath', path.join(root, 'missing-python.exe'));
      const result = await execute('doctor');
      assert.equal(result.exitCode, 2);
      assert.equal(result.payload.failure_stage, 'spawn');
      await setting('pythonPath', undefined);
    });
    await setting('runnerPath', path.join(repo, 'tests/fixtures/fake_runner.py'));
    await setting('timeoutSeconds', 30);
    await setting('autoSaveBeforeRun', true);
    let editor;
    let result;
    await check('actual installed file execution over fake SASPy and UTF-8 transport', async () => {
      editor = await showSource('合成サンプル.sas', "/* FAKE SASPy — SAS未接続 */\ndata x; label='日本語'; run;\n");
      assert.equal(editor.document.languageId, 'sas');
      result = await execute('runFile');
      assert.equal(result.exitCode, 0, JSON.stringify(result));
      assert.equal(result.payload.ok, true);
      assert.equal(result.snapshot.stale, false);
      assert.match(result.payload.listing, /日本語/);
      assert.equal(result.payload.input_sha256, crypto.createHash('sha256').update(editor.document.getText()).digest('hex'));
    });
    if (mode === 'demo') await demoPause('success');
    await check('raw log provider preserves content and is read-only', async () => {
      await execute('showLog');
      const document = vscode.window.activeTextEditor.document;
      assert.equal(document.uri.scheme, 'sas-runner');
      assert.equal(document.getText(), result.payload.log);
      // WorkspaceEdit is an extension-authority API, not a user's typing action.
      await vscode.commands.executeCommand('type', { text: 'should not apply' });
      assert.equal(document.getText(), result.payload.log);
      assert.equal(document.isDirty, false);
    });
    await check('raw listing preserves damaged text, whitespace and table separators', async () => {
      await execute('showResults');
      const document = vscode.window.activeTextEditor.document;
      assert.equal(document.languageId, 'plaintext');
      assert.equal(document.getText(), result.payload.listing);
      assert.match(document.getText(), /���/);
      assert.match(document.getText(), /-----/);
    });
    if (mode === 'demo') await demoPause('listing');
    await check('selection execution includes only the selected content', async () => {
      editor = await showSource('選択試験.sas', 'FAKE_ERROR outside selection\n日本語の選択\n');
      editor.selection = new vscode.Selection(1, 0, 1, '日本語の選択'.length);
      result = await execute('runSelection');
      assert.equal(result.payload.ok, true);
      assert.equal(result.payload.input_sha256, crypto.createHash('sha256').update('日本語の選択').digest('hex'));
      editor.selections = [new vscode.Selection(0, 0, 0, 4), new vscode.Selection(1, 0, 1, 4)];
      assert.equal((await execute('runSelection')).rejected, true);
    });
    await check('SAS error becomes file diagnostics on the source URI', async () => {
      editor = await showSource('意図的エラー.sas', '/* FAKE SASPy — SAS未接続 */\nFAKE_ERROR\n');
      result = await execute('runFile');
      assert.equal(result.exitCode, 1);
      const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
      assert.equal(diagnostics.length, 1);
      assert.match(diagnostics[0].message, /22-322/);
      assert.match(diagnostics[0].message, /file全体/);
    });
    if (mode === 'demo') { await demoPause('error'); ok = true; return; }
    await check('HTML listing is inert plaintext without a webview or navigation', async () => {
      await setting('results', 'HTML');
      await showSource('HTML-result.sas', '/* synthetic HTML result */');
      const result = await execute('runFile');
      assert.equal(result.payload.ok, true);
      await execute('showResults');
      const document = vscode.window.activeTextEditor.document;
      assert.equal(document.uri.scheme, 'sas-runner');
      assert.equal(document.languageId, 'plaintext');
      assert.equal(document.getText(), result.payload.listing);
      assert.match(document.getText(), /<script>/);
      assert.equal(globalThis.SAS_UNSAFE_HTML, undefined);
      await setting('results', 'TEXT');
    });
    await check('warning policy produces consistent JSON, exit code and UI result', async () => {
      editor = await showSource('warning.sas', 'FAKE_WARNING');
      assert.equal((await execute('runFile')).exitCode, 0);
      await setting('failOnWarning', true);
      assert.equal((await execute('runFile')).exitCode, 1);
      await setting('failOnWarning', false);
    });
    await check('dirty no-autosave is refused and autosave runs the saved content', async () => {
      editor = await showSource('dirty.sas', 'data x; run;');
      await editor.edit(builder => builder.insert(new vscode.Position(0, 0), '/* edited */\n'));
      await setting('autoSaveBeforeRun', false);
      assert.equal((await execute('runFile')).rejected, true);
      await setting('autoSaveBeforeRun', true);
      const result = await execute('runFile');
      assert.equal(result.payload.ok, true);
      assert.equal(editor.document.isDirty, false);
    });
    await check('overlap and doctor during a job are refused; editing invalidates diagnostics', async () => {
      editor = await showSource('editing.sas', 'FAKE_SLOW FAKE_ERROR');
      const running = execute('runFile');
      await delay(150);
      assert.equal((await execute('runFile')).rejected, true);
      assert.equal((await execute('doctor')).rejected, true);
      await editor.edit(builder => builder.insert(new vscode.Position(0, 0), '/* newer */\n'));
      const result = await running;
      assert.equal(result.snapshot.stale, true);
      assert.equal(vscode.languages.getDiagnostics(editor.document.uri).length, 0);
      await editor.document.save();
    });
    await check('tab switch keeps the original document association', async () => {
      editor = await showSource('original.sas', 'FAKE_SLOW FAKE_ERROR');
      const original = editor.document;
      const running = execute('runFile');
      await delay(150);
      await showSource('other.sas', 'data other; run;');
      const result = await running;
      assert.equal(result.snapshot.uri.toString(), original.uri.toString());
      assert.equal(result.snapshot.stale, false);
      assert.equal(vscode.languages.getDiagnostics(original.uri).length, 1);
    });
    await check('closing the original document invalidates in-flight diagnostics', async () => {
      const closing = await showSource('close.sas', 'FAKE_SLOW FAKE_ERROR');
      const document = closing.document;
      const running = execute('runFile');
      await delay(150);
      const tab = vscode.window.tabGroups.all.flatMap(group => group.tabs)
        .find(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === document.uri.toString());
      assert.ok(tab);
      assert.equal(await vscode.window.tabGroups.close(tab, true), true);
      const result = await running;
      assert.equal(vscode.window.tabGroups.all.some(group => group.tabs.includes(tab)), false);
      assert.equal(result.snapshot.stale, true);
      assert.equal(vscode.languages.getDiagnostics(document.uri).length, 0);
    });
    await check('installed deactivation aborts an active owned process', async () => {
      await showSource('stop.sas', 'FAKE_SLOW');
      const running = execute('runFile');
      await delay(150);
      const main = path.join(extension.extensionPath, 'src/extension.js').toLowerCase();
      const loaded = Object.values(require.cache).filter(module => module.filename?.toLowerCase() === main);
      assert.equal(loaded.length, 1, 'Use the Extension Host loaded module, including its Windows path casing');
      await loaded[0].exports.deactivate();
      const result = await running;
      assert.equal(result.payload.cancelled, true, JSON.stringify(result));
      assert.equal(result.payload.cleanup.remote_stop, 'unknown');
    });
    ok = true;
  } finally {
    fs.writeFileSync(path.join(evidence, 'extension-' + mode + '.json'), JSON.stringify({ ok, mode,
      vscode: vscode.version, platform: process.platform, arch: process.arch,
      trusted: vscode.workspace.isTrusted, fakeBackend: !['untrusted', 'restart', 'live'].includes(mode),
      realSas: mode === 'live', tests: records }, null, 2));
  }
}
module.exports = { run };
