const { spawnSync } = require('node:child_process');
const { childEnvironment } = require('../src/shared/environment');
for (const args of [['scripts/check-js.js'], ['scripts/test.js'], ['bin/sas-runner.js', 'doctor', '--json']]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: childEnvironment() });
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log('Code checks passed. Non-strict doctor exit 0 is NOT proof of SAS readiness; inspect its ok/checks.');
