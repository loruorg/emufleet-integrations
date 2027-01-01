import type { Phone } from "@emufleet/client";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";
import { describe, type Line, type PhoneApp } from "./phone-list.ts";

function given(argument: unknown): Partial<Line> {
  return typeof argument === "object" && argument !== null ? argument : {};
}

/**
 * The phone that a command works on: the one of the menu, the only one, or the one that the user chooses. Undefined when
 * the user closes the list.
 */
export async function pickPhone(fleet: Fleet, argument: unknown): Promise<Phone | undefined> {
  const phones = await (await fleet.connect()).phones();
  const named = phones.find(({ id }) => id === given(argument).phone?.id);
  if (named || phones.length === 1) return named ?? phones[0];
  const items = phones.map((phone) => ({ label: phone.name, description: describe(fleet, phone), phone }));
  return (await vscode.window.showQuickPick(items, { placeHolder: "Choose a phone" }))?.phone;
}

/** The same for an app. With `open`, only the apps that are open count. */
export async function pickApp(fleet: Fleet, argument: unknown, open: boolean): Promise<PhoneApp | undefined> {
  const phones = await (await fleet.connect()).phones();
  const items = phones.flatMap((phone) => phone.apps.map((app) => ({ label: app.name, description: phone.name, app })));
  const named = items.find(({ app }) => app.id === given(argument).app?.id);
  if (named) return named.app;
  const fitting = items.filter(({ app }) => !open || app.state === "running");
  if (fitting.length === 0) throw new Error(open ? "No app is open. Open one first." : "There are no apps yet. Open an APK on a phone first.");
  if (fitting.length === 1) return fitting[0]?.app;
  return (await vscode.window.showQuickPick(fitting, { placeHolder: "Choose an app" }))?.app;
}
