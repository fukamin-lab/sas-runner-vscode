const assert = require("node:assert/strict");
const { formatProcessResult } = require("../src/shared/outputFormatter");
const { parsePayload } = require("../src/shared/runSasProcess");

// formatProcessResult: mojibake lines are dropped, clean listing survives.
const formatted = formatProcessResult({
  exitCode: 0,
  stderr: "",
  stdout: "",
  payload: {
    ok: true,
    issues: [],
    error_count: 0,
    warning_count: 0,
    log: "SAS ���\n24 data work.example;\n25 run;",
    listing: [
      "MEANS ���",
      "N          ���",
      "3      87.6666667       3.5118846      84.0000000      91.0000000",
    ].join("\n"),
  },
});

assert.match(formatted, /Status: OK/);
assert.match(formatted, /Errors: 0, Warnings: 0/);
assert.match(formatted, /\[SAS LISTING\]/);
assert.match(formatted, /3\s+87\.6666667\s+3\.5118846\s+84\.0000000\s+91\.0000000/);
assert.doesNotMatch(formatted, /�/);

// formatProcessResult: failed run shows issues and log.
const failed = formatProcessResult({
  exitCode: 1,
  stderr: "",
  stdout: "",
  payload: {
    ok: false,
    issues: [{ severity: "ERROR", message: "File WORK.MISSING.DATA does not exist." }],
    error_count: 1,
    warning_count: 0,
    log: "1 proc print data=work.missing;\nERROR: File WORK.MISSING.DATA does not exist.",
    listing: "",
  },
});

assert.match(failed, /Status: FAILED/);
assert.match(failed, /\[SAS ISSUES\]/);
assert.match(failed, /ERROR: File WORK\.MISSING\.DATA does not exist\./);
assert.match(failed, /\[SAS LOG\]/);

// parsePayload: pure JSON stdout.
assert.deepEqual(parsePayload('{"ok": true}'), { ok: true });

// parsePayload: tolerates stray lines around the JSON payload.
const noisy = 'SAS Connection established.\n{\n  "ok": false,\n  "error_count": 1\n}\ntrailing note';
assert.deepEqual(parsePayload(noisy), { ok: false, error_count: 1 });

// parsePayload: no JSON at all.
assert.equal(parsePayload("plain text output"), undefined);
assert.equal(parsePayload(""), undefined);

console.log("All tests passed.");
