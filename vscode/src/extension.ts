import * as vscode from "vscode";
import { registerCommands } from "./commands.ts";
import { Fleet } from "./fleet.ts";
import { Logs } from "./log.ts";
import { provideMcpServer } from "./mcp.ts";
import { PhoneList } from "./phone-list.ts";

export function activate(context: vscode.ExtensionContext): void {
  const fleet = new Fleet();
  const logs = new Logs(fleet);
  const list = vscode.window.createTreeView("emufleet.phones", { treeDataProvider: new PhoneList(fleet) });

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
    ...registerCommands({ fleet, logs }),
    provideMcpServer(fleet),
  );
  // The explorer menu and the MCP server need the state before the view is open.
  void fleet.refresh();
}
