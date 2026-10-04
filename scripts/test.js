const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pythonCandidates, childEnvironment } = require('../src/shared/environment');
const tests = fs.readdirSync('tests').filter(n => n.endsWith('.test.js')).map(n => path.join('tests', n));
const node = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit', env: childEnvironment() });
if (node.status !== 0) process.exit(node.status || 1);
let python;
for (const candidate of pythonCandidates()) {
  python = spawnSync(candidate, ['-I', '-m', 'unittest', 'discover', '-s', 'tests/python', '-v'], { stdio: 'inherit', env: childEnvironment() });
  if (python.error?.code !== 'ENOENT') break;
}
process.exitCode = python.status === 0 ? 0 : 1;
