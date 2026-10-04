// UI boundary tests use a VS Code mock. Real installed Extension Host tests are separate.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const defaults = Object.fromEntries(Object.entries(require('../package.json').contributes.configuration.properties).map(([k, v]) => [k.slice(10), v.default]));
let config = {};
let usedResource;
let started = 0;
let starter;
let callbacks;
const disposable = () => ({ dispose() {} });
const uri = name => ({ scheme: 'file', fsPath: name, toString: () => name });
const channels = [];
const mock = {
  env: {}, StatusBarAlignment: { Left: 1 }, DiagnosticSeverity: { Error: 0, Warning: 1 },
  Range: class { constructor(...values) { this.values = values; } },
  Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
  Uri: { parse: value => ({ path: value.replace('sas-runner:', ''), toString: () => value }) },
  EventEmitter: class { event() {} fire() {} dispose() {} },
  TabInputText: class { constructor(uri) { this.uri = uri; } },
  workspace: {
    isTrusted: true, workspaceFolders: [],
    getConfiguration: (section, resource) => {
      usedResource = resource;
      const selected = config[resource?.fsPath] || config;
      return { get: (key, fallback) => selected[key] ?? defaults[key] ?? fallback,
        inspect: key => ({ workspaceFolderValue: selected[key] }) };
    },
    registerTextDocumentContentProvider: disposable,
    onDidChangeTextDocument: callback => { callbacks.edit = callback; return disposable(); },
    onDidCloseTextDocument: callback => { callbacks.close = callback; return disposable(); },
  },
  languages: {
    createDiagnosticCollection: () => {
      const values = new Map();
      return { values, set: (u, list) => values.set(u.toString(), list), delete: u => values.delete(u.toString()), dispose() {} };
    },
  },
  window: {
    tabGroups: { all: [], onDidChangeTabs: callback => { callbacks.tabs = callback; return disposable(); } },
    showWarningMessage: async () => undefined, showErrorMessage: async () => undefined,
    createOutputChannel: () => {
      const output = { content: '', clears: 0, show() {}, dispose() {}, clear() { this.content = ''; this.clears++; }, appendLine(text) { this.content += text + '\n'; } };
      channels.push(output); return output;
    },
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
  },
};
const originalLoad = Module._load;
const realProcess = require('../src/shared/runSasProcess');
Module._load = function(name, ...rest) {
  if (name === 'vscode') return mock;
  if (name === './shared/runSasProcess') return {
    ...realProcess,
    runSasCode: options => { started++; return starter(options); },
    runSasFile: options => { started++; return starter(options); },
    runDoctor: options => { started++; return starter(options); },
  };
  return originalLoad.call(this, name, ...rest);
};
const { RunController } = require('../src/runController');
Module._load = originalLoad;

function document(name = 'file.sas') {
  return { uri: uri(path.resolve(name)), fileName: name, languageId: 'sas', isDirty: false, isUntitled: false,
    isClosed: false, version: 1, getText: () => 'data x; run;', save: async () => true };
}
function setup(doc = document()) {
  config = {}; started = 0; callbacks = {}; mock.workspace.isTrusted = true; mock.env.remoteName = undefined;
  mock.window.activeTextEditor = { document: doc, selections: [{}], selection: { start: 0, end: 1 } };
  starter = async () => ({ exitCode: 0, payload: { ok: true, issues: [], log: 'NOTE: done', listing: 'result', warning_count: 0 } });
  return new RunController({ extensionPath: path.resolve(__dirname, '..') });
}
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
test('trust, remote, language, URI, empty and multiple selections refuse direct invocation', async () => {
  const doc = document(); const c = setup(doc);
  try {
    mock.workspace.isTrusted = false; assert.equal((await c.run(false)).rejected, true); assert.equal((await c.doctor()).rejected, true);
    mock.workspace.isTrusted = true; mock.env.remoteName = 'ssh-remote'; assert.equal((await c.run(false)).rejected, true);
    mock.env.remoteName = undefined; doc.languageId = 'plaintext'; assert.equal((await c.run(false)).rejected, true);
    doc.languageId = 'sas'; doc.uri.scheme = 'vscode-remote'; assert.equal((await c.run(false)).rejected, true);
    doc.uri.scheme = 'file'; mock.window.activeTextEditor.selections = [{}, {}]; assert.equal((await c.run(true)).rejected, true);
    mock.window.activeTextEditor.selections = [{}]; doc.getText = () => ''; assert.equal((await c.run(true)).rejected, true);
    assert.equal(started, 0);
  } finally { c.dispose(); }
});
test('cancelled save, failed save and dirty no-autosave never execute', async () => {
  const doc = document(); const c = setup(doc); doc.isDirty = true;
  try {
    doc.save = async () => false; await c.run(false); assert.equal(started, 0);
    doc.save = async () => { throw new Error('save failed'); }; await c.run(false); assert.equal(started, 0);
    config = { autoSaveBeforeRun: false }; await c.run(false); assert.equal(started, 0);
  } finally { c.dispose(); }
});
test('reservation covers save, prevents overlap and doctor cannot clear the active output', async () => {
  const doc = document(); const c = setup(doc); doc.isDirty = true;
  const save = deferred(); doc.save = () => save.promise;
  try {
    const first = c.run(false);
    assert.equal((await c.run(false)).rejected, true);
    const clears = c.output.clears;
    assert.equal((await c.doctor()).rejected, true);
    assert.equal(c.output.clears, clears);
    doc.isDirty = false; save.resolve(true); await first;
    assert.equal(started, 1);
  } finally { c.dispose(); }
});
test('resource settings use the source document, not the active tab or first workspace', async () => {
  const doc = document('folder-b/test.sas'); const c = setup(doc);
  let options;
  config = { [doc.uri.fsPath]: { cfgname: 'folder-b' } };
  starter = async opts => { options = opts; return { exitCode: 0, payload: { ok: true, log: '', listing: '', issues: [] } }; };
  try {
    await c.run(true);
    assert.equal(usedResource, doc.uri);
    assert.equal(options.cfgname, 'folder-b');
  } finally { c.dispose(); }
});
test('editing or closing suppresses stale diagnostics; tab switching keeps original target', async () => {
  for (const action of ['edit', 'close', 'tab-close', 'switch']) {
    const doc = document(); const c = setup(doc); const gate = deferred(); starter = () => gate.promise;
    try {
      const running = c.run(false);
      if (action === 'edit') doc.version++;
      if (action === 'close') doc.isClosed = true;
      if (action === 'tab-close') callbacks.tabs?.({ closed: [{ input: new mock.TabInputText(doc.uri) }] });
      if (action === 'switch') mock.window.activeTextEditor = { document: document('another.sas') };
      gate.resolve({ exitCode: 1, payload: { ok: false, issues: [{ severity: 'ERROR', message: 'bad' }], log: 'ERROR: bad', listing: '' } });
      const result = await running;
      assert.equal(result.snapshot.stale, action !== 'switch');
      assert.equal(c.diagnostics.values.has(doc.uri.toString()), action === 'switch');
    } finally { c.dispose(); }
  }
});
test('only the changed document diagnostics clear, and history is bounded', async () => {
  const doc = document(); const c = setup(doc);
  try {
    const other = document('other.sas'); c.diagnostics.set(other.uri, ['keep']);
    starter = async () => ({ exitCode: 1, payload: { ok: false, issues: [{ severity: 'ERROR', message: 'bad' }], log: 'ERROR: bad', listing: '' } });
    await c.run(false);
    callbacks.edit({ document: doc, contentChanges: [{}] });
    assert.equal(c.diagnostics.values.has(doc.uri.toString()), false);
    assert.equal(c.diagnostics.values.has(other.uri.toString()), true);
    for (let i = 0; i < 5; i++) await c.run(false);
    assert.equal(c.history.length, 3);
  } finally { c.dispose(); }
});
test('deactivate aborts and waits for its owned process', async () => {
  const c = setup();
  starter = opts => new Promise(resolve => opts.signal.addEventListener('abort', () => resolve({ exitCode: 2, payload: { ok: false, cancelled: true, cleanup: { remote_stop: 'unknown' } } })));
  const running = c.run(false);
  assert.equal(started, 1);
  await c.shutdown();
  await running;
  assert.equal(c.disposed, true);
});
