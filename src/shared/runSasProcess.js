const { spawn } = require('node:child_process');
const path = require('node:path');
const { TextDecoder } = require('node:util');
const { pythonCandidates, childEnvironment } = require('./environment');
const { parsePayload, validateExit, failure } = require('./protocol');

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;

// One settlement point, bounded bytes, strict UTF-8, no shell or program replay.
function execProcess(command, args, options = {}) {
  const limit = options.maxOutputBytes || MAX_OUTPUT_BYTES;
  const timeoutMs = options.timeoutMs || 180000;
  return new Promise(resolve => {
    let child;
    let closed = false;
    let settled = false;
    let reason;
    let spawnError;
    let stdinError;
    let exitCode = null;
    let exitSignal = null;
    let bytes = 0;
    let stopPromise;
    let deadline;
    let stopDeadline;
    const stdout = [];
    const stderr = [];
    const signal = options.signal;
    const onAbort = () => stop('cancelled');

    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(stopDeadline);
      signal?.removeEventListener('abort', onAbort);
      let out = '';
      let err = '';
      let decodeError = false;
      try {
        out = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(stdout));
        err = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(stderr));
      } catch { decodeError = true; }
      const result = { exitCode, signal: exitSignal, stdout: out, stderr: err, spawnError,
        truncated: reason === 'output_limit', localStop: reason ? (closed && stopPromise ? 'requested' : 'unknown') : undefined };
      if (reason || spawnError || stdinError || decodeError || exitSignal || exitCode === null) {
        const stage = reason || (spawnError ? 'spawn' : stdinError ? 'stdin' : 'protocol');
        result.payload = failure(stage, {
          cancelled: '停止要求後、リモートSASの停止は確認できません。',
          timeout: '時間上限を超えました。リモートSASの停止は確認できません。',
          output_limit: '出力上限を超えました。取得を中断し、一部出力は欠落しています。',
          spawn: '指定Pythonを起動できません。pythonPathとdoctorを確認してください。',
          stdin: '入力を最後まで送信できません。',
          protocol: '異常終了またはUTF-8として読めない出力です。',
        }[stage] || '実行を完了できません。', {
          cancelled: reason === 'cancelled', timed_out: reason === 'timeout',
          cleanup: { status: reason || stdinError ? 'unknown' : 'not_started', remote_stop: 'unknown' },
        });
        result.exitCode = 2;
      } else if (options.help) {
        result.payload = undefined;
      } else {
        const payload = parsePayload(out, options);
        const error = payload ? validateExit(payload, exitCode, options) : '有効な結果JSONを取得できません（空出力・不正形式・型の不一致）。';
        result.payload = error ? failure('protocol', error, { cleanup: { status: 'unknown', remote_stop: 'unknown' } }) : payload;
        if (error) result.exitCode = 2;
      }
      resolve(result);
    }

    function terminateTree() {
      if (!child?.pid || closed || child.exitCode !== null || child.signalCode !== null) return Promise.resolve(false);
      if (process.platform === 'win32') {
        return new Promise(done => {
          const killer = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
            ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
          const timer = setTimeout(() => { killer.kill(); done(false); }, 4000);
          killer.once('error', () => { clearTimeout(timer); done(false); });
          killer.once('close', code => { clearTimeout(timer); done(code === 0); });
        });
      }
      try { process.kill(-child.pid, 'SIGKILL'); return Promise.resolve(true); }
      catch { return Promise.resolve(false); }
    }

    function stop(stage) {
      if (settled || closed || reason) return;
      reason = stage;
      options.onStopping?.(stage);
      stopPromise = terminateTree();
      stopDeadline = setTimeout(finish, 5000);
    }

    if (signal?.aborted) {
      reason = 'cancelled';
      finish();
      return;
    }
    if (options.input !== undefined && Buffer.byteLength(options.input) > MAX_INPUT_BYTES) {
      resolve({ exitCode: 2, stdout: '', stderr: '', payload: failure('input', '入力は8 MiB以下にしてください。') });
      return;
    }
    try {
      child = spawn(command, args, {
        cwd: options.cwd, env: options.env || childEnvironment(),
        shell: false, windowsHide: true, detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      spawnError = error.code || 'SPAWN_FAILED';
      finish();
      return;
    }
    function collect(target, chunk) {
      if (settled || reason === 'output_limit') return;
      if (bytes + chunk.length > limit) {
        const remaining = Math.max(0, limit - bytes);
        if (remaining) target.push(chunk.subarray(0, remaining));
        bytes = limit;
        stop('output_limit');
        return;
      }
      target.push(chunk);
      bytes += chunk.length;
    }
    child.stdout.on('data', chunk => collect(stdout, chunk));
    child.stderr.on('data', chunk => collect(stderr, chunk));
    child.stdin.on('error', error => {
      stdinError = error.code || 'STDIN_ERROR';
      stop('stdin');
    });
    child.once('error', error => { spawnError = error.code || 'SPAWN_FAILED'; });
    child.once('close', async (code, sig) => {
      closed = true;
      exitCode = code;
      exitSignal = sig;
      if (stopPromise) await stopPromise;
      finish();
    });
    deadline = setTimeout(() => stop('timeout'), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdin.end(options.input === undefined ? '' : options.input, 'utf8');
  });
}

function validateExtraArgs(args) {
  if (!Array.isArray(args) || !args.every(v => typeof v === 'string')) throw new Error('extraArgsは文字列配列です。');
  const allowed = new Set(['--cfgname', '--cfgfile', '--encoding', '--submit-timeout']);
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.has(args[i]) || seen.has(args[i]) || typeof args[i + 1] !== 'string' || !args[i + 1] || args[i + 1].startsWith('--')) {
      throw new Error('extraArgsにはcfgname、cfgfile、encoding、submit-timeoutを各1回だけ指定できます。');
    }
    seen.add(args[i]);
  }
  return args;
}

function effectiveArgs(options) {
  const extra = validateExtraArgs(options.extraArgs || []);
  for (const [setting, flag] of [['cfgname', '--cfgname'], ['cfgfile', '--cfgfile'], ['encoding', '--encoding']]) {
    if (options[setting] && extra.includes(flag)) throw new Error(flag + 'が設定とextraArgsで重複しています。');
  }
  return extra;
}

function buildRunArgs(options, target) {
  const extra = effectiveArgs(options);
  const args = [options.runnerPath, 'run', target, '--json', '--results', options.results || 'TEXT'];
  for (const [key, flag] of [['cfgname', '--cfgname'], ['cfgfile', '--cfgfile'], ['encoding', '--encoding'], ['runId', '--run-id']]) {
    if (options[key]) args.push(flag, options[key]);
  }
  if (options.failOnWarning) args.push('--fail-on-warning');
  if (options.timeoutMs) args.push('--timeout', String(options.timeoutMs / 1000));
  return [...args, ...extra];
}

async function execPython(options, args, input) {
  const bundled = path.resolve(args[0]) === path.resolve(__dirname, '../../python/sas_runner.py');
  const candidates = pythonCandidates(options.pythonPath);
  let result;
  for (const candidate of candidates) {
    result = await execProcess(candidate, ['-I', '-X', 'utf8', ...args], { requireSchema: bundled, ...options, input });
    // Fall back only if an automatically selected executable never started.
    if (result.spawnError !== 'ENOENT' && result.spawnError !== 'ENOTDIR') break;
  }
  return result;
}

function runSasFile(options) { return execPython(options, buildRunArgs(options, options.filePath)); }
function runSasCode(options) { return execPython(options, buildRunArgs(options, '-'), options.code); }
function runDoctor(options) {
  const extra = effectiveArgs(options);
  const args = [options.runnerPath, 'doctor', '--json'];
  for (const [key, flag] of [['cfgname', '--cfgname'], ['cfgfile', '--cfgfile']]) {
    const index = extra.indexOf(flag);
    const value = options[key] || (index >= 0 ? extra[index + 1] : '');
    if (value) args.push(flag, value);
  }
  return execPython({ ...options, command: 'doctor', timeoutMs: options.timeoutMs || 30000 }, args);
}
function defaultBundledRunnerPath(root) { return path.join(root, 'python', 'sas_runner.py'); }
module.exports = { execProcess, execPython, buildRunArgs, validateExtraArgs, defaultBundledRunnerPath, parsePayload, runDoctor, runSasCode, runSasFile };
