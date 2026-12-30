import { EmuFleetError, isActive, type Device, type EmuFleet } from "@emufleet/client";
import { join } from "node:path";
import * as vscode from "vscode";
import { createDevice } from "./create-device.ts";
import type { Fleet } from "./fleet.ts";
import type { Logs } from "./log.ts";
import { download, openApp } from "./open-app.ts";
import { pickDevice, pickRunning } from "./pick.ts";
import type { Screens } from "./screen.ts";

interface Parts {
  fleet: Fleet;
  screens: Screens;
  logs: Logs;
}

const APPS = { "Android apps": ["apk", "apks", "xapk", "aab"] };

function progress<T>(title: string, work: () => Promise<T>): Thenable<T> {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, work);
}

async function explain(error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const kind = error instanceof EmuFleetError ? error.kind : "";
  const [label, act] = kind === "not_set_up" ? (["Download", download] as const) : (["Open EmuFleet", openApp] as const);
  const helps = kind === "off" || kind === "not_set_up";
  if ((await vscode.window.showErrorMessage(message, ...(helps ? [label] : []))) === label) await act();
}

/** Each command with the device that it needs. */
export function registerCommands({ fleet, screens, logs }: Parts): vscode.Disposable[] {
  const command = (name: string, run: (given: unknown) => Promise<void>): vscode.Disposable =>
    vscode.commands.registerCommand(`emufleet.${name}`, async (given: unknown) => {
      try {
        await run(given);
      } catch (error) {
        await explain(error);
      }
    });

  /** A command on a running device. */
  const onRunning = (name: string, run: (device: Device, app: EmuFleet) => Promise<void>): vscode.Disposable =>
    command(name, async (given) => {
      const device = await pickRunning(fleet, given);
      if (device) await run(device, await fleet.connect());
    });

  const start = async (device: Device): Promise<void> => {
    const booted = await progress(`Starting ${device.display_name}`, async () => {
      const boot = (await fleet.connect()).boot(device.id, { headless: true });
      await fleet.refresh();
      return boot;
    });
    await fleet.refresh();
    screens.show(booted);
  };

  return [
    command("openApp", openApp),
    command("download", download),
    command("create", async () => {
      const device = await createDevice(await fleet.connect());
      if (!device) return;
      await fleet.refresh();
      await start(device);
    }),
    command("start", async (given) => {
      const device = await pickDevice(fleet, given, (d) => !isActive(d), "Each device runs already, or there is none.");
      if (device) await start(device);
    }),
    command("stop", async (given) => {
      const device = await pickDevice(fleet, given, isActive, "No device is running.");
      if (!device) return;
      await progress(`Stopping ${device.display_name}`, async () => (await fleet.connect()).stop(device.id));
      await fleet.refresh();
    }),
    onRunning("showScreen", async (device) => screens.show(device)),
    onRunning("openWindow", async (device, app) => {
      await app.tool("open_window", { device_id: device.id });
    }),
    onRunning("showLog", async (device, app) => logs.show(device, app.settings.sdk)),
    command("installApp", async (given) => {
      const file =
        given instanceof vscode.Uri
          ? given
          : (await vscode.window.showOpenDialog({ title: "Choose an app", openLabel: "Install", filters: APPS }))?.[0];
      const device = file && (await pickRunning(fleet, given));
      if (!file || !device) return;
      const app = await fleet.connect();
      const args = { device_id: device.id, path: file.fsPath, reinstall: true, allow_test: true, grant_permissions: true };
      await progress(`Installing on ${device.display_name}`, () => app.tool("install_apk", args));
      void vscode.window.showInformationMessage(`The app is on ${device.display_name}.`);
    }),
    onRunning("screenshot", async (device, app) => {
      const { image_base64 } = await app.tool<{ image_base64: string }>("screenshot", { device_id: device.id });
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
      const name = `${device.display_name.replaceAll(/\W+/g, "-")}-${Date.now()}.png`;
      const file = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(join(folder, name)), filters: { PNG: ["png"] } });
      if (!file) return;
      await vscode.workspace.fs.writeFile(file, Buffer.from(image_base64, "base64"));
      await vscode.commands.executeCommand("vscode.open", file);
    }),
    onRunning("openLink", async (device, app) => {
      const url = await vscode.window.showInputBox({ prompt: "Link to open", placeHolder: "https://example.com or myapp://product/42" });
      if (url) await app.tool("open_url", { device_id: device.id, url });
    }),
    onRunning("setLocation", async (device, app) => {
      const text = await vscode.window.showInputBox({
        prompt: "Latitude and longitude",
        placeHolder: "48.8584, 2.2945",
        validateInput: (value) => (parsePlace(value) ? null : "Write two numbers, such as 48.8584, 2.2945"),
      });
      const place = parsePlace(text ?? "");
      if (place) await app.tool("set_location", { device_id: device.id, ...place });
    }),
    onRunning("saveCheckpoint", async (device, app) => {
      const name = await vscode.window.showInputBox({ prompt: "Name of the checkpoint", value: "clean" });
      if (name) await progress(`Saving ${name}`, () => app.tool("save_snapshot", { device_id: device.id, name }));
    }),
    onRunning("loadCheckpoint", async (device, app) => {
      const all = await app.tool<{ name: string; isQuickboot: boolean }[]>("list_snapshots", { device_id: device.id });
      const names = all.filter((one) => !one.isQuickboot).map((one) => one.name);
      if (names.length === 0) throw new Error(`${device.display_name} has no checkpoints. Save one first.`);
      const name = await vscode.window.showQuickPick(names, { placeHolder: "The state of the device now is lost" });
      if (name) await progress(`Loading ${name}`, () => app.tool("load_snapshot", { device_id: device.id, name }));
    }),
  ];
}

function parsePlace(text: string): { latitude: number; longitude: number } | null {
  const [latitude = Number.NaN, longitude = Number.NaN, ...rest] = text.split(",").map((part) => (part.trim() ? Number(part) : Number.NaN));
  const valid = rest.length === 0 && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return valid ? { latitude, longitude } : null;
}
