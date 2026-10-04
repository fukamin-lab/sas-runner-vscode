const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { childEnvironment } = require('../src/shared/environment');
const repo = path.resolve(__dirname, '..');
const verification = path.join(repo, 'dist/verification');
const evidence = path.join(verification, 'extension-' + new Date().toISOString().replace(/[:.]/g, '-'));
const code = process.env.SAS_RUNNER_CODE || path.join(process.env.LOCALAPPDATA, 'Programs/Microsoft VS Code/Code.exe');
const installRoot = path.dirname(code);
const launcher = fs.readFileSync(path.join(installRoot, 'bin/code.cmd'), 'utf8');
const match = launcher.match(/"%~dp0\.\.\\([^"\r\n]*cli\.js)"/);
const cliPath = match ? path.resolve(installRoot, match[1]) : path.join(installRoot, 'resources/app/out/cli.js');
if (!cliPath.startsWith(installRoot + path.sep) || !fs.existsSync(cliPath)) throw new Error('Installed VS Code CLI was not found.');
const liveIndex = process.argv.indexOf('--live-config');
const livePythonIndex = process.argv.indexOf('--live-python');
const liveConfig = liveIndex < 0 ? undefined : process.argv[liveIndex + 1];
const livePython = livePythonIndex < 0 ? undefined : process.argv[livePythonIndex + 1];
if ((liveIndex >= 0 || livePythonIndex >= 0) && (!liveConfig || liveConfig.startsWith('--') || !livePython || !path.isAbsolute(livePython) || !fs.existsSync(livePython))) {
  throw new Error('Explicit approved --live-config and existing absolute --live-python are required.');
}
const vsix = path.join(repo, 'dist/sas-runner-vscode-0.4.0.vsix');
const vsixSha256 = crypto.createHash('sha256').update(fs.readFileSync(vsix)).digest('hex');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sas-runner-vscode-'));
const extensions = path.join(temp, 'extensions');
const records = [];
fs.mkdirSync(evidence, { recursive: true });
fs.writeFileSync(path.join(verification, 'extension-latest.json'), JSON.stringify({ evidence, temporaryRoot: temp }, null, 2));
fs.appendFileSync(path.join(verification, 'temporary-roots.jsonl'), JSON.stringify({ root: temp, createdBy: 'test-extension', evidence }) + '\n');
fs.writeFileSync(path.join(evidence, 'extension-test-temp.json'), JSON.stringify({ createdBy: 'sas-runner-productization-tests', root: temp }, null, 2));

function profile(name) {
  const user = path.join(temp, name);
  fs.mkdirSync(path.join(user, 'User'), { recursive: true });
  fs.writeFileSync(path.join(user, 'User/settings.json'), JSON.stringify({ 'workbench.startupEditor': 'none', 'extensions.autoCheckUpdates': false, 'extensions.autoUpdate': false, 'breadcrumbs.enabled': false }));
  return user;
}
function cli(user, args) {
  const result = spawnSync(code, [cliPath, '--user-data-dir', user, '--extensions-dir', extensions, ...args],
    { encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...childEnvironment(), ELECTRON_RUN_AS_NODE: '1' } });
  records.push({ operation: args[0], exitCode: result.status, output: result.stdout, stderr: result.stderr });
  if (result.status !== 0) throw new Error('VS Code CLI failed: ' + result.stderr);
  return result.stdout;
}
function host(mode, user, folder) {
  const args = ['--new-window', '--user-data-dir', user, '--extensions-dir', extensions,
    '--disable-updates', '--skip-welcome', '--skip-release-notes',
    '--extensionDevelopmentPath=' + path.join(repo, 'tests/host/harness'),
    '--extensionTestsPath=' + path.join(repo, 'tests/host/index.js')];
  if (folder) args.push(folder);
  // Official Extension Host entry, preserving Workspace Trust and Electron sandboxes.
  const env = { ...childEnvironment(), SAS_RUNNER_TEST_ROOT: temp, SAS_RUNNER_TEST_REPO: repo,
    SAS_RUNNER_TEST_EVIDENCE: evidence, SAS_RUNNER_TEST_MODE: mode };
  if (mode === 'live') Object.assign(env, { SAS_RUNNER_LIVE_CONFIG: liveConfig, SAS_RUNNER_LIVE_PYTHON: livePython });
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve, reject) => {
    const child = spawn(code, args, { env, shell: false });
    const log = fs.createWriteStream(path.join(evidence, 'extension-host-' + mode + '.txt'));
    const timeout = setTimeout(() => {
      if (child.pid) spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 });
      reject(new Error('Owned Extension Host timed out: ' + mode));
    }, ['demo', 'live'].includes(mode) ? 600000 : 120000);
    child.stdout.on('data', data => log.write(data));
    child.stderr.on('data', data => log.write(data));
    child.once('error', error => { clearTimeout(timeout); log.end(); reject(error); });
    child.once('exit', exitCode => {
      clearTimeout(timeout);
      log.end();
      records.push({ operation: 'Extension Host ' + mode, exitCode });
      const resultPath = path.join(evidence, 'extension-' + mode + '.json');
      if (exitCode !== 0 || !fs.existsSync(resultPath)) reject(new Error('Extension Host ' + mode + ' failed; inspect ' + resultPath));
      else {
        const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
        if (!result.ok) reject(new Error('Extension tests failed: ' + JSON.stringify(result.tests)));
        else { console.log(JSON.stringify(result)); resolve(); }
      }
    });
  });
}
async function main() {
  const trusted = profile('no-folder-user');
  cli(trusted, ['--install-extension', vsix]);
  if (!cli(trusted, ['--list-extensions', '--show-versions']).includes('local-dev.sas-runner-vscode@0.4.0')) throw new Error('VSIX not installed');
  if (liveConfig) {
    await host('live', trusted);
    cli(trusted, ['--uninstall-extension', 'local-dev.sas-runner-vscode']);
    if (cli(trusted, ['--list-extensions']).includes('local-dev.sas-runner-vscode')) throw new Error('Live test uninstall failed');
    return;
  }
  await host(process.argv.includes('--demo') ? 'demo' : 'trusted', trusted);
  if (process.argv.includes('--demo')) return;
  cli(trusted, ['--install-extension', vsix, '--force']);
  await host('restart', trusted);
  const untrusted = profile('untrusted-user');
  const folders = ['日本語 folder A', '日本語 folder B'].map((name, i) => {
    const folder = path.join(temp, name);
    fs.mkdirSync(path.join(folder, '.vscode'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.vscode/settings.json'), JSON.stringify({
      'sasRunner.results': i ? 'HTML' : 'TEXT', 'sasRunner.failOnWarning': Boolean(i),
    }));
    return { path: folder };
  });
  const workspace = path.join(temp, 'untrusted.code-workspace');
  fs.writeFileSync(workspace, JSON.stringify({ folders }));
  await host('untrusted', untrusted, workspace);
  cli(trusted, ['--uninstall-extension', 'local-dev.sas-runner-vscode']);
  if (cli(trusted, ['--list-extensions']).includes('local-dev.sas-runner-vscode')) throw new Error('Uninstall did not remove extension');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => {
  fs.writeFileSync(path.join(evidence, 'extension-installation.json'), JSON.stringify({ records, vsixSha256, temporaryRoot: temp, cleanup: 'pending' }, null, 2));
});
