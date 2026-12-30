import { ADB_SERVER_PORT, EmuFleetError, readSettings } from "@emufleet/client";
import { delimiter, join } from "node:path";
import * as vscode from "vscode";

const SETTING = "emufleet.terminal.useDevices";

function apply(variables: vscode.GlobalEnvironmentVariableCollection): void {
  variables.clear();
  if (!vscode.workspace.getConfiguration().get<boolean>(SETTING)) return;
  variables.description = "Lets adb find the devices of EmuFleet";
  variables.replace("ANDROID_ADB_SERVER_PORT", String(ADB_SERVER_PORT));
  if (process.env["ANDROID_HOME"] || process.env["ANDROID_SDK_ROOT"]) return;
  try {
    const { sdk } = readSettings();
    variables.replace("ANDROID_HOME", sdk);
    variables.append("PATH", delimiter + join(sdk, "platform-tools"));
  } catch (error) {
    // Without EmuFleet there is no SDK to point at. The port alone does no harm.
    if (!(error instanceof EmuFleetError)) throw error;
  }
}

export function useDevicesInTerminal(context: vscode.ExtensionContext): vscode.Disposable {
  apply(context.environmentVariableCollection);
  return vscode.workspace.onDidChangeConfiguration((change) => {
    if (change.affectsConfiguration(SETTING)) apply(context.environmentVariableCollection);
  });
}
