const vscode = require("vscode");
const { updateDiagnostics } = require("./diagnostics");
const { getSettings, workspaceCwd } = require("./settings");
const { runDoctor, runSasCode, runSasFile } = require("./shared/runSasProcess");
const { formatProcessResult } = require("./shared/outputFormatter");

const output = vscode.window.createOutputChannel("SAS Runner");
const diagnostics = vscode.languages.createDiagnosticCollection("sas-runner");

function activate(context) {
  context.subscriptions.push(output, diagnostics);
  context.subscriptions.push(
    vscode.commands.registerCommand("sasRunner.runFile", () => runCurrentFile(context)),
    vscode.commands.registerCommand("sasRunner.runSelection", () => runSelection(context)),
    vscode.commands.registerCommand("sasRunner.doctor", () => doctor(context)),
  );
}

function deactivate() {
  diagnostics.dispose();
  output.dispose();
}

async function runCurrentFile(context) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("Open a SAS file before running.");
    return;
  }

  if (editor.document.isUntitled) {
    vscode.window.showWarningMessage("Save the SAS file before running.");
    return;
  }

  const settings = getSettings(context);
  if (settings.autoSaveBeforeRun && editor.document.isDirty) {
    await editor.document.save();
  }

  const filePath = editor.document.uri.fsPath;
  await executeRun(settings, editor.document, filePath, (options) =>
    runSasFile({ ...options, filePath }),
  );
}

async function runSelection(context) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("Open a SAS file before running.");
    return;
  }

  const selectedText = editor.document.getText(editor.selection);
  if (!selectedText.trim()) {
    vscode.window.showWarningMessage("Select SAS code before running selection.");
    return;
  }

  const settings = getSettings(context);
  await executeRun(settings, editor.document, `selection from ${editor.document.fileName}`, (options) =>
    runSasCode({ ...options, code: selectedText }),
  );
}

async function doctor(context) {
  const settings = getSettings(context);
  output.clear();
  output.show(true);
  output.appendLine("Checking SAS Runner setup...");

  try {
    const result = await runDoctor({
      pythonPath: settings.pythonPath,
      runnerPath: settings.runnerPath,
      cwd: workspaceCwd(),
    });
    output.appendLine(formatProcessResult(result));
    if (result.payload && result.payload.ok) {
      vscode.window.showInformationMessage("SAS Runner setup check completed.");
    } else {
      vscode.window.showWarningMessage("SAS Runner setup is incomplete. See output for details.");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(`Failed to run setup check: ${message}`);
    vscode.window.showErrorMessage("SAS Runner setup check failed.");
  }
}

async function executeRun(settings, document, label, start) {
  output.clear();
  output.show(true);
  output.appendLine(`Running SAS: ${label}`);
  output.appendLine("");

  try {
    const result = await start({
      pythonPath: settings.pythonPath,
      runnerPath: settings.runnerPath,
      cwd: workspaceCwd(document),
      results: settings.results,
      failOnWarning: settings.failOnWarning,
      extraArgs: settings.extraArgs,
    });

    output.appendLine(formatProcessResult(result));
    updateDiagnostics(diagnostics, document, result.payload);

    if (result.payload ? result.payload.ok : result.exitCode === 0) {
      vscode.window.showInformationMessage("SAS run completed.");
    } else {
      vscode.window.showErrorMessage("SAS run failed. See SAS Runner output.");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(`Failed to run SAS: ${message}`);
    vscode.window.showErrorMessage("SAS run failed before execution.");
  }
}

module.exports = {
  activate,
  deactivate,
};
