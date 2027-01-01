import { EmuFleetError, type EmuFleet } from "@emufleet/client";
import { join } from "node:path";
import * as vscode from "vscode";
import { changePhone } from "./change-phone.ts";
import type { Fleet } from "./fleet.ts";
import type { Logs } from "./log.ts";
import { newPhone } from "./new-phone.ts";
import { openFile } from "./open-file.ts";
import type { PhoneApp } from "./phone-list.ts";
import { pickApp, pickPhone } from "./pick.ts";
import { download, openProgram } from "./program.ts";

interface Parts {
  fleet: Fleet;
  logs: Logs;
}

/** The kinds of errors that one press can help with. */
const HELP: Record<string, readonly [label: string, act: () => Promise<void>]> = {
  not_set_up: ["Download", download],
  old: ["Download", download],
  off: ["Open EmuFleet", openProgram],
  setup_needed: ["Open EmuFleet", openProgram],
  missing_abi: ["Open EmuFleet", openProgram],
};

async function explain(error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const help = error instanceof EmuFleetError ? HELP[error.kind] : undefined;
  const choice = await vscode.window.showErrorMessage(message, ...(help ? [help[0]] : []));
  if (choice) await help?.[1]();
}

/** Each command with the phone or the app that it needs. */
export function registerCommands({ fleet, logs }: Parts): vscode.Disposable[] {
  const command = (name: string, run: (given: unknown) => Promise<void>): vscode.Disposable =>
    vscode.commands.registerCommand(`emufleet.${name}`, async (given: unknown) => {
      try {
        await run(given);
      } catch (error) {
        await explain(error);
      }
      await fleet.refresh();
    });

  const onApp = (name: string, run: (app: PhoneApp, emufleet: EmuFleet) => Promise<void>, { open = true } = {}): vscode.Disposable =>
    command(name, async (given) => {
      const app = await pickApp(fleet, given, open);
      if (app) await run(app, await fleet.connect());
    });

  return [
    command("openProgram", openProgram),
    command("download", download),
    command("newPhone", async () => {
      await newPhone(await fleet.connect());
    }),
    command("changePhone", async (given) => {
      const phone = await pickPhone(fleet, given);
      if (phone) await changePhone(await fleet.connect(), phone);
    }),
    command("openFile", (given) => openFile(fleet, given)),
    onApp(
      "open",
      async ({ id, name }, emufleet) => {
        const progress = { location: vscode.ProgressLocation.Notification, title: `Opening ${name}` };
        await vscode.window.withProgress(progress, () => emufleet.openApp(id));
      },
      { open: false },
    ),
    onApp("close", ({ id }, emufleet) => emufleet.closeApp(id)),
    onApp("showLog", async (app) => logs.show(app)),
    onApp("screenshot", async ({ id, name }, emufleet) => {
      const { image_base64 } = await emufleet.tool<{ image_base64: string }>("screenshot_computer_app", { app_id: id });
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
      const file = join(folder, `${name.replaceAll(/\W+/g, "-")}-${Date.now()}.png`);
      const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(file), filters: { PNG: ["png"] } });
      if (!target) return;
      await vscode.workspace.fs.writeFile(target, Buffer.from(image_base64, "base64"));
      await vscode.commands.executeCommand("vscode.open", target);
    }),
    onApp("openLink", async ({ id, name }, emufleet) => {
      const url = await vscode.window.showInputBox({ prompt: `Link to open in ${name}`, placeHolder: "https://example.com or myapp://product/42" });
      if (url) await emufleet.tool("control_computer_app", { app_id: id, action: "open_url", arguments: { url } });
    }),
  ];
}
