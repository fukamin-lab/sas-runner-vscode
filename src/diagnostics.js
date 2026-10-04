const vscode = require('vscode');
function updateDiagnostics(collection, document, payload, runId) {
  if (!document || document.isClosed) return;
  const issues = payload?.issues || [];
  if (!issues.length) { collection.delete(document.uri); return; }
  const range = new vscode.Range(0, 0, 0, 0);
  collection.set(document.uri, issues.map(issue => {
    const severity = issue.severity === 'ERROR' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
    const diagnostic = new vscode.Diagnostic(range,
      issue.severity + (issue.code ? ' ' + issue.code : '') + ': ' + issue.message +
      '\nfile全体の診断です。ソース行は未特定。元ログを確認してください。', severity);
    diagnostic.source = 'SAS Runner';
    diagnostic.code = { value: runId, target: vscode.Uri.parse('sas-runner:/' + runId + '/log') };
    return diagnostic;
  }));
}
module.exports = { updateDiagnostics };
