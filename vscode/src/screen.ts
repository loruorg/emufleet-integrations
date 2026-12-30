import { EmuFleetError, type Device } from "@emufleet/client";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";
import { page, type FromPage, type ToPage } from "./screen-page.ts";

/** Between two pictures, so that a fast computer does not spend all its time on them. */
const PAUSE = 60;
const RETRY = 1_500;

interface Shot {
  image_base64: string;
}

/** The live screen of one device in an editor tab. Clicks, drags and keys go to the device. */
export class Screens {
  readonly #fleet: Fleet;
  readonly #media: vscode.Uri;
  readonly #open = new Map<string, vscode.WebviewPanel>();

  constructor(fleet: Fleet, extension: vscode.Uri) {
    this.#fleet = fleet;
    this.#media = vscode.Uri.joinPath(extension, "media");
  }

  show(device: Device): void {
    const open = this.#open.get(device.id);
    if (open) return open.reveal();
    const panel = vscode.window.createWebviewPanel("emufleet.screen", device.display_name, vscode.ViewColumn.Beside, {
      enableScripts: true,
      localResourceRoots: [this.#media],
    });
    this.#open.set(device.id, panel);
    panel.iconPath = vscode.Uri.joinPath(this.#media, "tab.svg");
    panel.webview.html = page(panel.webview, this.#media, device.display_name, randomBytes(16).toString("base64"));
    const send = (message: ToPage): Thenable<boolean> => panel.webview.postMessage(message);
    const messages = panel.webview.onDidReceiveMessage((message: FromPage) => void this.#act(device, message, send));
    panel.onDidDispose(() => {
      this.#open.delete(device.id);
      messages.dispose();
    });
    void this.#stream(device, panel, send);
  }

  async #stream(device: Device, panel: vscode.WebviewPanel, send: (message: ToPage) => Thenable<boolean>): Promise<void> {
    while (this.#open.get(device.id) === panel) {
      if (!panel.visible) {
        await sleep(RETRY);
        continue;
      }
      try {
        const max_width = vscode.workspace.getConfiguration("emufleet").get<number>("screen.width", 540);
        const fleet = await this.#fleet.connect();
        const args = { device_id: device.id, max_width, format: "jpeg", quality: 70 };
        const { image_base64 } = await fleet.tool<Shot>("screenshot", args);
        if (this.#open.get(device.id) === panel) await send({ kind: "picture", data: image_base64 });
        await sleep(PAUSE);
      } catch (error) {
        if (this.#open.get(device.id) !== panel) return;
        await send({ kind: "problem", text: error instanceof Error ? error.message : String(error) });
        await sleep(RETRY);
      }
    }
  }

  async #act(device: Device, { tool, args }: FromPage, send: (message: ToPage) => Thenable<boolean>): Promise<void> {
    try {
      await (await this.#fleet.connect()).tool(tool, { ...args, device_id: device.id });
    } catch (error) {
      if (!(error instanceof EmuFleetError)) throw error;
      await send({ kind: "problem", text: error.message });
    }
  }
}
