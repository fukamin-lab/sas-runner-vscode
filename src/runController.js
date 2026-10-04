const vscode = require('vscode');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { getSettings, workspaceCwd } = require('./settings');
const { updateDiagnostics } = require('./diagnostics');
const { runDoctor, runSasCode, runSasFile } = require('./shared/runSasProcess');
const { formatProcessResult } = require('./shared/outputFormatter');

const HISTORY_LIMIT = 3;
const DISPLAY_LIMIT = 128 * 1024;
class RunController {
  constructor(context) {
    this.context = context;
    this.active = undefined;
    this.history = [];
    this.needsStopReview = false;
    this.disposed = false;
    this.output = vscode.window.createOutputChannel('SAS Runner');
    this.setupOutput = vscode.window.createOutputChannel('SAS Runner — 設定確認');
    this.diagnostics = vscode.languages.createDiagnosticCollection('sas-runner');
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
    this.status.command = 'sasRunner.showLog';
    this.change = new vscode.EventEmitter();
    this.disposables = [
      this.output, this.setupOutput, this.diagnostics, this.status, this.change,
      vscode.workspace.registerTextDocumentContentProvider('sas-runner', {
        onDidChange: this.change.event,
        provideTextDocumentContent: uri => {
          const [, id, kind] = uri.path.split('/');
          const entry = this.history.find(item => item.id === id);
          return entry ? String(entry.result.payload?.[kind] ?? 'この実行では取得できませんでした。') : '保持期間を過ぎた結果です（直近3件）。';
        },
      }),
      vscode.workspace.onDidChangeTextDocument(event => {
        if (event.contentChanges.length) this.diagnostics.delete(event.document.uri);
      }),
      vscode.workspace.onDidCloseTextDocument(document => this.diagnostics.delete(document.uri)),
      vscode.window.tabGroups.onDidChangeTabs(event => {
        for (const tab of event.closed) {
          if (!(tab.input instanceof vscode.TabInputText)) continue;
          const uri = tab.input.uri;
          const stillOpen = vscode.window.tabGroups.all.some(group => group.tabs.some(other =>
            other.input instanceof vscode.TabInputText && other.input.uri.toString() === uri.toString()));
          if (stillOpen) continue;
          this.diagnostics.delete(uri);
          if (this.active?.uri?.toString() === uri.toString()) this.active.documentClosed = true;
        }
      }),
    ];
    this.setState('待機');
    this.status.show();
  }
  setState(state) {
    if (this.disposed) return;
    this.state = state;
    this.status.text = 'SAS: ' + state;
    this.status.tooltip = '毎回独立セッションです。WORK・マクロ・オプションは次回に引き継がれません。';
  }
  guard() {
    if (!vscode.workspace.isTrusted) return '未信頼workspaceではSAS実行・設定確認を開始できません。';
    if (process.platform !== 'win32' || process.arch !== 'x64' || vscode.env.remoteName) return 'この版の対象はWindows x64のローカルVS Code Desktopです。';
    if (this.active) return 'SAS処理中です。完了または停止の確認を待ってください。';
    if (this.disposed) return '拡張を終了しています。';
    return undefined;
  }
  reject(message) {
    vscode.window.showWarningMessage(message);
    return { ok: false, rejected: true, error: message };
  }
  async run(selection) {
    const error = this.guard();
    if (error) return this.reject(error);
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    if (!document || document.languageId !== 'sas') return this.reject('SAS文書を開いてください。');
    if (!['file', ...(selection ? ['untitled'] : [])].includes(document.uri.scheme)) return this.reject('ローカルのSAS fileを開いてください。');
    if (selection && editor.selections.length !== 1) return this.reject('選択範囲は1つにしてください。複数選択は連結しません。');
    if (!selection && document.isUntitled) return this.reject('fileを保存してから実行してください。');
    const token = { abort: new AbortController(), uri: document.uri };
    this.active = token; // Reserve before awaiting save/confirmation.
    this.setState('準備中');
    try {
      if (this.needsStopReview) {
        const choice = await vscode.window.showWarningMessage('前回のリモートSAS停止は未確認です。二重処理を防ぐためSAS側の状態を確認してください。', { modal: true }, 'SAS側を確認しました');
        if (choice !== 'SAS側を確認しました') return { ok: false, rejected: true };
        this.needsStopReview = false;
      }
      const settings = getSettings(this.context, document.uri);
      if (!selection && document.isDirty) {
        if (!settings.autoSaveBeforeRun) return this.reject('画面と異なる保存済み版を実行しないため、先に保存してください。');
        const saved = await document.save();
        if (!saved || document.isDirty || document.isClosed) return this.reject('保存が完了しなかったため、実行しませんでした。');
      }
      if (document.isClosed || token.abort.signal.aborted) return { ok: false, rejected: true };
      const range = selection ? editor.selection : undefined;
      const code = document.getText(range);
      if (!code.trim()) return this.reject('実行するSASコードが空です。');
      const snapshot = {
        id: randomUUID(), uri: document.uri, version: document.version,
        hash: createHash('sha256').update(code, 'utf8').digest('hex'),
        selection: range ? { start: range.start, end: range.end } : undefined,
        label: (selection ? '選択範囲: ' : '') + path.basename(document.fileName),
        started: new Date().toISOString(),
      };
      this.output.clear();
      this.output.show(true);
      this.output.appendLine(snapshot.label + '\nRun ID: ' + snapshot.id + '\n開始: ' + snapshot.started +
        '\n毎回独立セッションです。WORK・マクロ・オプションは引き継がれません。\n');
      this.diagnostics.delete(document.uri);
      this.setState('接続・実行中');
      const options = { ...settings, cwd: workspaceCwd(document), runId: snapshot.id,
        signal: token.abort.signal, onStopping: () => this.setState('停止要求中') };
      token.promise = selection ? runSasCode({ ...options, code }) : runSasFile({ ...options, filePath: document.uri.fsPath });
      const result = await token.promise;
      if (this.disposed) return result;
      snapshot.ended = new Date().toISOString();
      snapshot.stale = token.documentClosed || document.isClosed || document.version !== snapshot.version ||
        (result.payload?.input_sha256 !== undefined && result.payload.input_sha256 !== snapshot.hash);
      const previous = this.history.length === HISTORY_LIMIT ? this.history.pop() : undefined;
      this.history.unshift({ ...snapshot, result });
      if (previous) for (const kind of ['log', 'listing']) this.change.fire(vscode.Uri.parse('sas-runner:/' + previous.id + '/' + kind));
      let display = formatProcessResult(result);
      if (display.length > DISPLAY_LIMIT) display = display.slice(0, DISPLAY_LIMIT) +
        '\n[表示上限: 要約を省略しました。「元ログを開く」「結果を開く」で取得済み全文を確認できます。]';
      this.output.appendLine(display + '\n終了: ' + snapshot.ended);
      if (snapshot.stale) this.output.appendLine('実行時と文書が異なるか、文書が閉じられました。診断は現在の文書へ適用していません。');
      else updateDiagnostics(this.diagnostics, document, result.payload, snapshot.id);
      const p = result.payload;
      this.needsStopReview = p?.cleanup?.remote_stop === 'unknown' && p?.failure_stage !== 'spawn';
      const state = p?.timed_out ? 'タイムアウト・停止確認不能'
        : this.needsStopReview ? '停止確認不能'
        : p?.ok ? (p.warning_count ? '警告あり' : '成功') : '失敗';
      this.setState(state);
      if (!p?.ok) vscode.window.showErrorMessage('SAS: ' + state + '。' + (p?.hint || '詳細を確認してください。'), '詳細を開く').then(action => {
        if (action && !this.disposed) this.output.show(true);
      });
      return { ...result, snapshot };
    } catch (error) {
      this.setState('失敗');
      this.output.appendLine('実行開始・設定の失敗: ' + error.message);
      vscode.window.showErrorMessage(error.message);
      return { ok: false, error: error.message };
    } finally {
      if (this.active === token) this.active = undefined;
      if (this.state === '準備中' || this.state === '停止要求中') this.setState('待機');
    }
  }
  async doctor() {
    const error = this.guard();
    if (error) return this.reject(error);
    const token = { abort: new AbortController() };
    this.active = token;
    this.setState('設定確認中');
    try {
      let resource = vscode.window.activeTextEditor?.document.uri;
      if (resource?.scheme !== 'file') resource = undefined;
      if (!resource && vscode.workspace.workspaceFolders?.length > 1) {
        const folder = await vscode.window.showWorkspaceFolderPick({ placeHolder: '設定を確認するfolder' });
        if (!folder) return { ok: false, rejected: true };
        resource = folder.uri;
      }
      const settings = getSettings(this.context, resource);
      this.setupOutput.clear();
      this.setupOutput.show(true);
      token.promise = runDoctor({ ...settings, timeoutMs: Math.min(settings.timeoutMs, 30000), signal: token.abort.signal });
      const result = await token.promise;
      if (!this.disposed) {
        this.setupOutput.appendLine(formatProcessResult(result));
        this.setState(result.payload?.ok ? 'ローカル設定確認済み' : '設定に不足・未確認');
      }
      return result;
    } catch (error) {
      this.setState('設定確認失敗');
      this.setupOutput.appendLine(error.message);
      return this.reject(error.message);
    } finally {
      if (this.active === token) this.active = undefined;
      if (this.state === '設定確認中') this.setState('待機');
    }
  }
  stop() {
    if (this.active) {
      this.setState('停止要求中');
      this.active.abort.abort();
    }
  }
  async showRaw(kind) {
    const entry = this.history[0];
    if (!entry) return this.reject('保持している実行結果がありません。');
    const uri = vscode.Uri.parse('sas-runner:/' + entry.id + '/' + kind);
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.languages.setTextDocumentLanguage(document, 'plaintext');
    return vscode.window.showTextDocument(document, { preview: false });
  }
  async shutdown() {
    this.stop();
    if (this.active?.promise) await this.active.promise;
    this.dispose();
  }
  dispose() {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    for (const item of this.disposables) item.dispose();
    this.history = [];
  }
}
module.exports = { RunController, HISTORY_LIMIT, DISPLAY_LIMIT };
