const vscode = require("vscode");

function updateDiagnostics(collection, document, payload) {
  if (!document) {
    return;
  }

  const issues = (payload && payload.issues) || [];
  if (!issues.length) {
    collection.delete(document.uri);
    return;
  }

  const range = new vscode.Range(0, 0, 0, Math.max(1, document.lineAt(0).text.length));
  collection.set(
    document.uri,
    issues.map((issue) => toDiagnostic(issue, range)),
  );
}

function toDiagnostic(issue, range) {
  const severity =
    issue.severity === "ERROR" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
  return new vscode.Diagnostic(range, `${issue.severity}: ${issue.message}`, severity);
}

module.exports = {
  updateDiagnostics,
};
