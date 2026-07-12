const { spawn } = require("node:child_process");
const path = require("node:path");

function parsePayload(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return undefined;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    // Tolerate stray non-JSON lines around the payload (older runners or
    // direct fd writes that bypass the runner's stdout redirection).
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) {
      return undefined;
    }

    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}

function execPython(pythonPath, args, { cwd, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonPath, args, {
      cwd,
      shell: false,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (exitCode) => {
      resolve({
        exitCode,
        stdout,
        stderr,
        payload: parsePayload(stdout),
      });
    });

    child.stdin.end(input === undefined ? "" : input);
  });
}

function buildRunArgs(options, target) {
  const args = [
    options.runnerPath,
    "run",
    target,
    "--json",
    "--results",
    options.results || "TEXT",
  ];

  if (options.cfgname) {
    args.push("--cfgname", options.cfgname);
  }

  if (options.failOnWarning) {
    args.push("--fail-on-warning");
  }

  if (options.extraArgs && options.extraArgs.length) {
    args.push(...options.extraArgs);
  }

  return args;
}

function runSasFile(options) {
  return execPython(options.pythonPath, buildRunArgs(options, options.filePath), {
    cwd: options.cwd,
  });
}

function runSasCode(options) {
  return execPython(options.pythonPath, buildRunArgs(options, "-"), {
    cwd: options.cwd,
    input: options.code,
  });
}

function runDoctor(options) {
  return execPython(options.pythonPath, [options.runnerPath, "doctor", "--json"], {
    cwd: options.cwd,
  });
}

function defaultBundledRunnerPath(extensionRoot) {
  return path.join(extensionRoot, "python", "sas_runner.py");
}

module.exports = {
  defaultBundledRunnerPath,
  parsePayload,
  runDoctor,
  runSasCode,
  runSasFile,
};
