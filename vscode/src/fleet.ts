import { EmuFleet, EmuFleetError, type Device, type ErrorKind } from "@emufleet/client";
import * as vscode from "vscode";

const POLL = 2_000;

/** The devices as the app has them. It asks the app again while something in the window shows them. */
export class Fleet implements vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.#changed.event;
  devices: Device[] = [];
  state: "on" | ErrorKind = "off";
  #watchers = 0;
  #timer: NodeJS.Timeout | undefined;
  #seen = "";

  connect(): Promise<EmuFleet> {
    return EmuFleet.connect();
  }

  async refresh(): Promise<void> {
    try {
      this.devices = await (await this.connect()).devices();
      this.state = "on";
    } catch (error) {
      if (!(error instanceof EmuFleetError)) throw error;
      this.devices = [];
      this.state = error.kind;
    }
    const seen = JSON.stringify([this.state, this.devices]);
    if (seen === this.#seen) return;
    this.#seen = seen;
    await vscode.commands.executeCommand("setContext", "emufleet.state", this.state);
    this.#changed.fire();
  }

  /** Keeps the list fresh until the result is disposed. */
  watch(): vscode.Disposable {
    this.#watchers += 1;
    if (this.#watchers === 1) void this.#poll();
    return new vscode.Disposable(() => {
      this.#watchers -= 1;
    });
  }

  async #poll(): Promise<void> {
    clearTimeout(this.#timer);
    if (this.#watchers === 0) return;
    await this.refresh();
    this.#timer = setTimeout(() => void this.#poll(), POLL);
  }

  dispose(): void {
    this.#watchers = 0;
    clearTimeout(this.#timer);
    this.#changed.dispose();
  }
}
