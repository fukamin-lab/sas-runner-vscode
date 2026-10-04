const fs = require('node:fs');
const path = require('node:path');

function pythonCandidates(explicit, env = process.env) {
  if (explicit || env.SAS_RUNNER_PYTHON) return [explicit || env.SAS_RUNNER_PYTHON];
  const candidates = ['python', 'python3'];
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    const root = path.join(env.LOCALAPPDATA, 'Programs', 'Python');
    try {
      const dirs = fs.readdirSync(root).filter(name => /^Python\d+$/.test(name));
      dirs.sort((a, b) => Number(b.slice(6)) - Number(a.slice(6)));
      candidates.push(...dirs.map(name => path.join(root, name, 'python.exe')).filter(p => fs.existsSync(p)));
    } catch { /* Missing discovery directory is expected. */ }
  }
  return candidates;
}

function childEnvironment(base = process.env) {
  const env = { ...base, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
  // Windows treats these names case-insensitively; Node's spawn sorts duplicate keys.
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path');
  let searchPath = pathKey ? env[pathKey] : '';
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
  if (process.platform === 'win32') {
    if (env.JAVA_HOME) {
      searchPath = path.join(env.JAVA_HOME, 'bin') + path.delimiter + searchPath;
    } else if (!searchPath.split(path.delimiter).some(p => fs.existsSync(path.join(p.replace(/^"|"$/g, ''), 'java.exe')))) {
      for (const name of ['Eclipse Adoptium', 'Java']) {
        const root = path.join(env.ProgramFiles || 'C:\\Program Files', name);
        try {
          const dirs = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
          const bin = dirs.map(d => path.join(root, d, 'bin')).find(p => fs.existsSync(path.join(p, 'java.exe')));
          if (bin) { searchPath = bin + path.delimiter + searchPath; break; }
        } catch { /* Doctor reports missing Java. */ }
      }
    }
  }
  env.PATH = searchPath;
  return env;
}

module.exports = { pythonCandidates, childEnvironment };
