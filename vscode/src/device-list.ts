import type { Device, DeviceStatus } from "@emufleet/client";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";

const LOOK: Partial<Record<DeviceStatus, { icon: string; text: string; color?: string }>> = {
  running: { icon: "vm-running", text: "running", color: "testing.iconPassed" },
  booting: { icon: "loading~spin", text: "starting" },
  stopping: { icon: "loading~spin", text: "stopping" },
  notResponding: { icon: "warning", text: "does not answer", color: "list.warningForeground" },
  error: { icon: "error", text: "failed", color: "list.errorForeground" },
};

/** The device list in the side bar. A click on a running device opens its screen. */
export class DeviceList implements vscode.TreeDataProvider<Device> {
  readonly #fleet: Fleet;
  readonly onDidChangeTreeData: vscode.Event<void>;

  constructor(fleet: Fleet) {
    this.#fleet = fleet;
    this.onDidChangeTreeData = fleet.onDidChange;
  }

  getChildren(parent?: Device): Device[] {
    return parent ? [] : this.#fleet.devices;
  }

  getTreeItem(device: Device): vscode.TreeItem {
    const { icon, text, color } = LOOK[device.status] ?? { icon: "vm-outline", text: "" };
    const item = new vscode.TreeItem(device.display_name);
    item.id = device.id;
    item.description = [`API ${device.api_level}`, text].filter(Boolean).join(", ");
    item.iconPath = new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined);
    // A device that failed can be started again.
    item.contextValue = device.status === "error" ? "stopped" : device.status;
    if (device.error_message) item.tooltip = device.error_message;
    if (device.status === "running") {
      item.command = { command: "emufleet.showScreen", title: "Show the Screen", arguments: [device] };
    }
    return item;
  }
}
