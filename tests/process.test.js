const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { execProcess, runSasCode, validateExtraArgs } = require('../src/shared/runSasProcess');
const { pythonCandidates } = require('../src/shared/environment');
const fixture = path.join(__dirname, 'fixtures/process.js');
const run = (mode, options = {}) => execProcess(process.execPath, [fixture, mode], { timeoutMs: 3000, ...options });

test('valid JSON, split UTF-8 chunks and stderr chatter', async () => {
  for (const mode of ['valid', 'split', 'stderr']) {
    const result = await run(mode);
    assert.equal(result.exitCode, 0, JSON.stringify(result));
    assert.equal(result.payload.ok, true);
    assert.match(result.payload.log, /日本語/);
  }
});
test('empty, malformed, noisy, arbitrary, invalid UTF-8, wrong exit, signal all fail', async () => {
  for (const mode of ['empty', 'truncated', 'noise', 'arbitrary', 'utf8_error', 'wrong_exit', 'signal']) {
    const result = await run(mode);
    assert.equal(result.exitCode, 2, mode);
    assert.equal(result.payload.ok, false, mode);
    assert.equal(result.payload.failure_stage, 'protocol', mode);
    assert.equal(result.payload.cleanup.remote_stop, 'unknown', mode);
  }
});
test('spawn failure returns one machine readable failure', async () => {
  const result = await execProcess(path.join(os.tmpdir(), 'absent-sas-python.exe'), []);
  assert.equal(result.exitCode, 2);
  assert.equal(result.payload.failure_stage, 'spawn');
});
test('bounded output fails and declares truncation', async () => {
  const result = await run('flood', { maxOutputBytes: 32768 });
  assert.equal(result.payload.failure_stage, 'output_limit');
  assert.equal(result.truncated, true);
  assert.ok(Buffer.byteLength(result.stdout) <= 32768);
});
test('timeout and cancellation do not claim remote termination', async () => {
  const timeout = await run('wait', { timeoutMs: 150 });
  assert.equal(timeout.payload.timed_out, true);
  assert.equal(timeout.payload.cleanup.remote_stop, 'unknown');
  const controller = new AbortController();
  const promise = run('wait', { signal: controller.signal });
  setTimeout(() => controller.abort(), 150);
  const result = await promise;
  assert.equal(result.payload.cancelled, true);
  assert.equal(result.exitCode, 2);
});
test('already cancelled run never starts and stdin errors cannot succeed', async () => {
  const controller = new AbortController(); controller.abort();
  assert.equal((await run('valid', { signal: controller.signal })).payload.cancelled, true);
  assert.equal((await run('early_close', { input: 'a'.repeat(4 * 1024 * 1024) })).payload.ok, false);
});
test('only the owned process tree is stopped', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sas-runner-owned-'));
  const file = path.join(temp, 'pid');
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' });
  try {
    const result = await execProcess(process.execPath, [fixture, 'tree', file], { timeoutMs: 1200 });
    assert.equal(result.payload.timed_out, true);
    assert.ok(fs.existsSync(file), 'child was spawned');
    const childPid = Number(fs.readFileSync(file, 'utf8'));
    assert.throws(() => process.kill(childPid, 0), /ESRCH/);
    assert.doesNotThrow(() => process.kill(unrelated.pid, 0));
  } finally {
    unrelated.kill();
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
});
test('explicit Python never falls back, including the CLI', async () => {
  const missing = path.join(os.tmpdir(), 'absent-explicit-python.exe');
  assert.deepEqual(pythonCandidates(missing), [missing]);
  const result = await runSasCode({ pythonPath: missing, runnerPath: path.join(__dirname, '../python/sas_runner.py'), code: 'data x; run;' });
  assert.equal(result.payload.failure_stage, 'spawn');
  const cli = spawnSync(process.execPath, [path.join(__dirname, '../bin/sas-runner.js'), 'doctor', '--json'], { env: { ...process.env, SAS_RUNNER_PYTHON: missing }, encoding: 'utf8', timeout: 10000 });
  assert.equal(cli.status, 2);
  assert.equal(JSON.parse(cli.stdout).ok, false);
});
test('extraArgs cannot override JSON contract or introduce commands', () => {
  for (const args of [['--json'], ['doctor'], ['--results', 'HTML'], ['--cfgname', 'a', '--cfgname', 'b'], [42], ['--cfgfile']]) assert.throws(() => validateExtraArgs(args));
  assert.deepEqual(validateExtraArgs(['--cfgname', 'oda']), ['--cfgname', 'oda']);
});

test('CLI finds stdin positional target regardless of option order', () => {
  const { inputTarget } = require('../bin/sas-runner');
  for (const args of [['run', '-', '--json'], ['run', '--json', '-'], ['run', '--encoding', 'utf-8', '-', '--json'], ['run', '--cfgname=oda', '--json', '-']]) assert.equal(inputTarget(args), '-');
  assert.equal(inputTarget(['run', '--cfgfile', '-', 'file.sas']), 'file.sas');
});

test('Windows Job Object cleans descendants on normal and abnormal Python exit', async () => {
  if (process.platform !== 'win32') return;
  for (const code of [0, 2]) {
    const result = spawnSync(pythonCandidates()[0], ['-I', path.join(__dirname, 'fixtures/job_owner.py'), String(code)], { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, code, result.stderr);
    const childPid = Number(result.stdout.trim());
    assert.ok(childPid > 0);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.throws(() => process.kill(childPid, 0), /ESRCH/);
  }
});
