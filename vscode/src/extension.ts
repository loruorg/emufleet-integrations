import * as vscode from "vscode";
import { registerCommands } from "./commands.ts";
import { DeviceList } from "./device-list.ts";
import { Fleet } from "./fleet.ts";
import { Logs } from "./log.ts";
import { provideMcpServer } from "./mcp.ts";
import { Screens } from "./screen.ts";
import { useDevicesInTerminal } from "./terminal.ts";

export function activate(context: vscode.ExtensionContext): void {
  const fleet = new Fleet();
  const logs = new Logs();
  const screens = new Screens(fleet, context.extensionUri);
  const list = vscode.window.createTreeView("emufleet.devices", { treeDataProvider: new DeviceList(fleet) });

  let watch: vscode.Disposable | undefined;
  const follow = (visible: boolean): void => {
    watch?.dispose();
    watch = visible ? fleet.watch() : undefined;
  };
  follow(list.visible);

  context.subscriptions.push(
    fleet,
    logs,
    list,
    list.onDidChangeVisibility(({ visible }) => follow(visible)),
    ...registerCommands({ fleet, screens, logs }),
    useDevicesInTerminal(context),
    provideMcpServer(fleet),
  );
  // The explorer menu and the MCP server need the state before the view is open.
  void fleet.refresh();
}
