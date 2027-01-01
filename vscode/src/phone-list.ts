import type { Phone } from "@emufleet/client";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";

export type PhoneApp = Phone["apps"][number];

/** A line of the list: a phone, or an app on it. */
export interface Line {
  phone: Phone;
  app?: PhoneApp;
}

const LOOK: Record<string, { icon: string; text: string; color?: string }> = {
  running: { icon: "vm-running", text: "open", color: "testing.iconPassed" },
  starting: { icon: "loading~spin", text: "opening" },
  closing: { icon: "loading~spin", text: "closing" },
};

const COUNTRIES = new Intl.DisplayNames("en", { type: "region" });

export function countryName(code: string): string {
  return COUNTRIES.of(code) ?? code;
}

/** The list in the side bar. A click on an app opens it, or brings its window to the front. */
export class PhoneList implements vscode.TreeDataProvider<Line> {
  readonly #fleet: Fleet;
  readonly onDidChangeTreeData: vscode.Event<void>;

  constructor(fleet: Fleet) {
    this.#fleet = fleet;
    this.onDidChangeTreeData = fleet.onDidChange;
  }

  getChildren(line?: Line): Line[] {
    if (!line) return this.#fleet.phones.map((phone) => ({ phone }));
    return line.app ? [] : line.phone.apps.map((app) => ({ phone: line.phone, app }));
  }

  getTreeItem({ phone, app }: Line): vscode.TreeItem {
    return app ? appItem(app) : this.#phoneItem(phone);
  }

  #phoneItem(phone: Phone): vscode.TreeItem {
    const isEmpty = phone.apps.length === 0;
    const item = new vscode.TreeItem(phone.name, vscode.TreeItemCollapsibleState[isEmpty ? "None" : "Expanded"]);
    // VS Code keeps a line with the same id folded, so a phone with its first app is a new line.
    item.id = isEmpty ? `${phone.id} empty` : phone.id;
    const model = this.#fleet.modelName(phone);
    item.description = [model === phone.name ? "" : model, countryName(phone.country)].filter(Boolean).join(", ");
    item.iconPath = new vscode.ThemeIcon("device-mobile");
    item.contextValue = "phone";
    return item;
  }
}

function appItem(app: PhoneApp): vscode.TreeItem {
  const { icon, text, color } = LOOK[app.state] ?? { icon: "package", text: "" };
  const item = new vscode.TreeItem(app.name);
  item.id = app.id;
  item.description = text;
  item.tooltip = app.package;
  item.iconPath = new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined);
  item.contextValue = app.state === "running" ? "open" : "closed";
  item.command = { command: "emufleet.open", title: "Open", arguments: [{ app }] };
  return item;
}
