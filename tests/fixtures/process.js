const { spawn } = require('node:child_process');
const fs = require('node:fs');
const mode = process.argv[2];
const payload = { schema_version: 1, ok: true, source: 'fake.sas', issues: [], error_count: 0, warning_count: 0,
  log: 'NOTE: 日本語\r\n', listing: '合成\t42\n', cleanup: { status: 'completed', local_exit_code: 0 },
  run_id: 'fake-process-run', input_sha256: 'a'.repeat(64), sas_syscc: 0 };
const json = JSON.stringify(payload);
switch (mode) {
  case 'valid': process.stdout.write(json); break;
  case 'split': {
    const bytes = Buffer.from(json);
    const start = bytes.indexOf(Buffer.from('日'));
    process.stdout.write(bytes.subarray(0, start + 1));
    setTimeout(() => process.stdout.write(bytes.subarray(start + 1, start + 2)), 50);
    setTimeout(() => process.stdout.write(bytes.subarray(start + 2)), 100);
    break;
  }
  case 'empty': break;
  case 'truncated': process.stdout.write(json.slice(0, 30)); break;
  case 'noise': process.stdout.write('noise\n' + json); break;
  case 'arbitrary': process.stdout.write('{"ok":true}'); break;
  case 'wrong_exit': process.stdout.write(json); process.exitCode = 1; break;
  case 'stderr': process.stderr.write('synthetic connection chatter\n'); process.stdout.write(json); break;
  case 'utf8_error': process.stdout.write(Buffer.from([0xff, 0xfe])); break;
  case 'flood': setInterval(() => process.stdout.write('x'.repeat(65536)), 1); break;
  case 'wait': setInterval(() => {}, 1000); break;
  case 'early_close': process.stdin.destroy(); process.exit(0); break;
  case 'signal': process.kill(process.pid, 'SIGTERM'); break;
  case 'tree': {
    const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
    fs.writeFileSync(process.argv[3], String(child.pid));
    setInterval(() => {}, 1000);
    break;
  }
  default: process.exitCode = 2;
}
