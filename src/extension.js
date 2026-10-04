const vscode = require('vscode');
const { RunController } = require('./runController');
let controller;
function activate(context) {
  controller = new RunController(context);
  context.subscriptions.push(controller);
  for (const [name, action] of Object.entries({
    runFile: () => controller.run(false),
    runSelection: () => controller.run(true),
    doctor: () => controller.doctor(),
    stop: () => controller.stop(),
    showLog: () => controller.showRaw('log'),
    showResults: () => controller.showRaw('listing'),
    openSettings: () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:local-dev.sas-runner-vscode'),
  })) context.subscriptions.push(vscode.commands.registerCommand('sasRunner.' + name, action));
}
async function deactivate() { if (controller) await controller.shutdown(); }
module.exports = { activate, deactivate };
