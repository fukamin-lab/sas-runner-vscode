const vscode = require("vscode");
const { defaultBundledRunnerPath } = require("./shared/runSasProcess");

function getSettings(context) {
  const config = vscode.workspace.getConfiguration("sasRunner");
  const configuredRunnerPath = config.get("runnerPath", "").trim();

  return {
    pythonPath: config.get("pythonPath", "python"),
    runnerPath: configuredRunnerPath || defaultBundledRunnerPath(context.extensionPath),
    results: config.get("results", "TEXT"),
    failOnWarning: config.get("failOnWarning", false),
    autoSaveBeforeRun: config.get("autoSaveBeforeRun", true),
    extraArgs: config.get("extraArgs", []),
  };
}

function workspaceCwd(document) {
  if (document) {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    if (folder) {
      return folder.uri.fsPath;
    }
  }

  return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
    ? vscode.workspace.workspaceFolders[0].uri.fsPath
    : undefined;
}

module.exports = {
  getSettings,
  workspaceCwd,
};
