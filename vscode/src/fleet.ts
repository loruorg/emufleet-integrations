import { EmuFleet, EmuFleetError, type ErrorKind, type Phone } from "@emufleet/client";
import * as vscode from "vscode";

const POLL = 2_000;

/** The phones and their apps as EmuFleet has them. It asks again while something in the window shows them. */
export class Fleet implements vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.#changed.event;
  phones: Phone[] = [];
  state: "on" | ErrorKind = "off";
  /** The full name of each model, such as `Google Pixel 8`. The list of models is a part of the app and never changes. */
  #models = new Map<string, string>();
  #watchers = 0;
  #timer: NodeJS.Timeout | undefined;
  #seen = "";

  connect(): Promise<EmuFleet> {
    return EmuFleet.connect();
  }

  modelName(phone: Phone): string {
    return this.#models.get(phone.model_id) ?? phone.model_id;
  }

  async refresh(): Promise<void> {
    try {
      const app = await this.connect();
      this.phones = await app.phones();
      if (this.phones.some(({ model_id }) => !this.#models.has(model_id))) {
        this.#models = new Map((await app.phoneModels()).map(({ id, maker, name }) => [id, `${maker} ${name}`]));
      }
      this.state = "on";
    } catch (error) {
      if (!(error instanceof EmuFleetError)) throw error;
      this.phones = [];
      this.state = error.kind;
    }
    const seen = JSON.stringify([this.state, this.phones]);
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
