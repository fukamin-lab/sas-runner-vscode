function formatProcessResult(result) {
  const lines = [];

  if (result.stderr && result.stderr.trim()) {
    lines.push("[stderr]", result.stderr.trim(), "");
  }

  if (result.payload) {
    lines.push(...formatPayload(result.payload));
  } else if (result.stdout && result.stdout.trim()) {
    lines.push(result.stdout.trim());
  } else {
    lines.push(`Process exited with code ${result.exitCode || "unknown"}.`);
  }

  return trimBlankEdges(lines).join("\n");
}

function formatPayload(payload) {
  if (payload.checks) {
    return [JSON.stringify(payload.checks, null, 2)];
  }

  const lines = [];
  if (payload.error) {
    lines.push(`Runner error: ${payload.error}`);
  }
  if (payload.hint) {
    lines.push(payload.hint);
  }

  lines.push(`Status: ${payload.ok ? "OK" : "FAILED"}`);
  lines.push(`Errors: ${payload.error_count || 0}, Warnings: ${payload.warning_count || 0}`, "");

  const issues = payload.issues || [];
  if (issues.length) {
    lines.push("[SAS ISSUES]");
    for (const issue of issues) {
      lines.push(`${issue.severity}: ${issue.message}`);
    }
    lines.push("");
  } else {
    lines.push("SAS log: no ERROR/WARNING lines detected.", "");
  }

  if (payload.log && (!payload.ok || issues.length)) {
    appendCleanBlock(lines, "[SAS LOG]", payload.log);
  }

  if (payload.listing) {
    appendCleanBlock(lines, "[SAS LISTING]", payload.listing);
  }

  return trimBlankEdges(lines);
}

function appendCleanBlock(lines, title, text) {
  const cleaned = cleanSasText(text);
  if (!cleaned) {
    return;
  }

  lines.push(title, cleaned, "");
}

function cleanSasText(text) {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map(cleanSasLine)
    .filter((line) => !isMostlyMojibake(line));

  const compacted = [];
  for (const line of lines) {
    if (!line.trim() && (!compacted.length || !compacted[compacted.length - 1].trim())) {
      continue;
    }
    compacted.push(line.replace(/\s+$/u, ""));
  }

  return trimBlankEdges(compacted).join("\n");
}

function cleanSasLine(line) {
  return line
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, "")
    .replace(/\u00a0/gu, " ");
}

function isMostlyMojibake(line) {
  const trimmed = line.trim();
  if (!trimmed) {
    return false;
  }

  const replacementCount = (trimmed.match(/\uFFFD/gu) || []).length;
  if (replacementCount && replacementCount / trimmed.length > 0.03) {
    return true;
  }

  return /^[\s|+\-=\uFFFD]+$/u.test(trimmed);
}

function trimBlankEdges(lines) {
  const trimmed = [...lines];
  while (trimmed.length && !String(trimmed[0]).trim()) {
    trimmed.shift();
  }
  while (trimmed.length && !String(trimmed[trimmed.length - 1]).trim()) {
    trimmed.pop();
  }
  return trimmed;
}

module.exports = {
  formatProcessResult,
};
