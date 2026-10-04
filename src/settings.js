const path = require('node:path');
const fs = require('node:fs');
const vscode = require('vscode');
const { defaultBundledRunnerPath, validateExtraArgs } = require('./shared/runSasProcess');

function getSettings(context, resource) {
  const config = vscode.workspace.getConfiguration('sasRunner', resource);
  const explicit = key => {
    const value = config.inspect(key);
    return value && [value.globalValue, value.workspaceValue, value.workspaceFolderValue].some(v => v !== undefined);
  };
  const settings = {
    pythonPath: explicit('pythonPath') ? config.get('pythonPath') : undefined,
    runnerPath: config.get('runnerPath', '') || defaultBundledRunnerPath(context.extensionPath),
    cfgname: config.get('cfgname', ''),
    cfgfile: config.get('cfgfile', ''),
    encoding: config.get('encoding', 'utf-8'),
    results: config.get('results', 'TEXT'),
    failOnWarning: config.get('failOnWarning', false),
    autoSaveBeforeRun: config.get('autoSaveBeforeRun', true),
    extraArgs: validateExtraArgs(config.get('extraArgs', [])),
    timeoutMs: config.get('timeoutSeconds', 180) * 1000,
  };
  for (const name of ['runnerPath', 'cfgname', 'cfgfile', 'encoding', 'results']) {
    if (typeof settings[name] !== 'string') throw new Error(name + 'は文字列で指定してください。');
  }
  if (settings.pythonPath !== undefined && (typeof settings.pythonPath !== 'string' || !settings.pythonPath.trim())) throw new Error('pythonPathを確認してください。');
  for (const name of ['runnerPath', 'cfgfile']) {
    if (settings[name] && (!path.isAbsolute(settings[name]) || !fs.existsSync(settings[name]) || !fs.statSync(settings[name]).isFile())) throw new Error(name + 'には存在するfileの絶対pathを指定してください。');
  }
  if (!['TEXT', 'HTML'].includes(settings.results)) throw new Error('resultsはTEXTまたはHTMLです。');
  if (![settings.failOnWarning, settings.autoSaveBeforeRun].every(v => typeof v === 'boolean')) throw new Error('実行設定の型が不正です。');
  if (!Number.isFinite(settings.timeoutMs) || settings.timeoutMs < 1000 || settings.timeoutMs > 86400000) throw new Error('timeoutSecondsは1〜86400です。');
  if (settings.extraArgs.includes('--encoding') && !explicit('encoding')) settings.encoding = '';
  return settings;
}

function workspaceCwd(document) {
  // CWD is not a Python/module/config discovery location. The runner uses -I.
  if (document?.uri.scheme === 'file') return path.dirname(document.uri.fsPath);
  return undefined;
}
module.exports = { getSettings, workspaceCwd };
