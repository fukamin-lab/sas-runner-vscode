#!/usr/bin/env node

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function pythonCandidates() {
  if (process.env.SAS_RUNNER_PYTHON) {
    return [process.env.SAS_RUNNER_PYTHON];
  }

  const candidates = [];
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    const pythonRoot = path.join(process.env.LOCALAPPDATA, "Programs", "Python");
    try {
      const installs = fs
        .readdirSync(pythonRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(pythonRoot, entry.name, "python.exe"))
        .filter((candidate) => fs.existsSync(candidate))
        .sort()
        .reverse();
      candidates.push(...installs);
    } catch {
      // Fall back to PATH-based discovery below.
    }
  }

  candidates.push("python", "python3");
  return candidates;
}

function javaEnv() {
  if (process.platform !== "win32") {
    return process.env;
  }

  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const roots = [
    path.join(programFiles, "Eclipse Adoptium"),
    path.join(programFiles, "Java"),
  ];
  const javaBins = [];

  for (const root of roots) {
    try {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) {
          continue;
        }
        const binPath = path.join(root, entry.name, "bin");
        if (fs.existsSync(path.join(binPath, "java.exe"))) {
          javaBins.push(binPath);
        }
      }
    } catch {
      // Java may already be on PATH or absent; the Python doctor will report it.
    }
  }

  if (!javaBins.length) {
    return process.env;
  }

  return {
    ...process.env,
    PATH: `${javaBins.join(path.delimiter)}${path.delimiter}${process.env.PATH || ""}`,
    JAVA_HOME: process.env.JAVA_HOME || path.dirname(javaBins[0]),
  };
}

const runnerPath = path.join(__dirname, "..", "python", "sas_runner.py");
const args = [runnerPath, ...process.argv.slice(2)];
const childEnv = javaEnv();

function spawnRunner(candidates) {
  const [pythonPath, ...rest] = candidates;
  const child = spawn(pythonPath, args, {
    env: childEnv,
    stdio: "inherit",
    shell: false,
    windowsHide: true,
  });

  child.on("error", (error) => {
    if (rest.length) {
      spawnRunner(rest);
      return;
    }
    console.error(`Failed to start Python runner: ${error.message}`);
    process.exitCode = 2;
  });

  child.on("close", (code) => {
    process.exitCode = code || 0;
  });
}

spawnRunner(pythonCandidates());
