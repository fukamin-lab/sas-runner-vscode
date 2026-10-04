#!/usr/bin/env node
const path = require('node:path');
const { TextDecoder } = require('node:util');
const { execPython } = require('../src/shared/runSasProcess');
const { failure } = require('../src/shared/protocol');
const { formatProcessResult } = require('../src/shared/outputFormatter');

async function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const command = argv[0] || 'run';
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    let input;
    if (command === 'run' && inputTarget(argv) === '-') {
      const chunks = [];
      let size = 0;
      for await (const chunk of process.stdin) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) throw new Error('stdinは8 MiB以下にしてください。');
        chunks.push(chunk);
      }
      input = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    }
    const timeoutIndex = argv.indexOf('--timeout');
    const timeoutSeconds = timeoutIndex >= 0 ? Number(argv[timeoutIndex + 1]) : 180;
    const help = argv.includes('--help') || argv.includes('-h');
    const args = [...argv];
    if (!help && !json) args.push('--json');
    const result = await execPython({
      command, strict: argv.includes('--strict'), help,
      timeoutMs: command === 'doctor' ? 30000 : (timeoutSeconds > 0 && timeoutSeconds <= 86400 ? timeoutSeconds * 1000 + 1500 : 10000),
      failOnWarning: argv.includes('--fail-on-warning'), signal: controller.signal,
    }, [path.join(__dirname, '..', 'python', 'sas_runner.py'), ...args], input);
    if (help && !result.payload) process.stdout.write(result.stdout);
    else if (json) process.stdout.write(JSON.stringify(result.payload) + '\n');
    else process.stdout.write(formatProcessResult(result) + '\n');
    if (json && result.stderr) process.stderr.write(result.stderr);
    return Number.isInteger(result.exitCode) ? result.exitCode : 2;
  } catch (error) {
    const payload = failure('input', error.message);
    process.stdout.write(json ? JSON.stringify(payload) + '\n' : payload.error + '\n');
    return 2;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
if (require.main === module) main().then(code => { process.exitCode = code; });
function inputTarget(argv) {
  const takesValue = new Set(['--cfgname', '--cfgfile', '--encoding', '--results', '--submit-timeout', '--timeout', '--run-id']);
  for (let i = 1; i < argv.length; i++) {
    if (takesValue.has(argv[i])) { i++; continue; }
    if (argv[i] === '--') return argv[i + 1];
    if (argv[i] === '-' || !argv[i].startsWith('-')) return argv[i];
  }
  return undefined;
}
module.exports = { main, inputTarget };
