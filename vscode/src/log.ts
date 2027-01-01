import { EmuFleetError, type EmuFleet } from "@emufleet/client";
import { setTimeout as sleep } from "node:timers/promises";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";
import type { PhoneApp } from "./phone-list.ts";

const POLL = 1_000;
const LINES = 500;

interface Line {
  time_ms: number;
  level: string;
  tag: string;
  message: string;
  thread: number;
}

type Level = "trace" | "debug" | "info" | "warn" | "error";
const LEVELS: Record<string, Level> = { verbose: "trace", debug: "debug", info: "info", warn: "warn", error: "error", fatal: "error" };

interface Log {
  channel: vscode.LogOutputChannel;
  follows: boolean;
  last: Line | undefined;
}

/** What came after the last line that is known. The app answers with its last lines each time. */
export function news(lines: Line[], last: Line | undefined): Line[] {
  if (!last) return lines;
  const at = lines.findLastIndex((line) => line.time_ms === last.time_ms && line.thread === last.thread && line.tag === last.tag && line.message === last.message);
  return lines.slice(at + 1);
}

/** One output channel for each app. The level menu and the filter of the Output view work on it. */
export class Logs implements vscode.Disposable {
  readonly #fleet: Fleet;
  readonly #logs = new Map<string, Log>();

  constructor(fleet: Fleet) {
    this.#fleet = fleet;
  }

  show(app: PhoneApp): void {
    let log = this.#logs.get(app.id);
    if (!log) {
      log = { channel: vscode.window.createOutputChannel(`${app.name} Log`, { log: true }), follows: false, last: undefined };
      this.#logs.set(app.id, log);
    }
    log.channel.show(true);
    if (!log.follows) void this.#follow(log, app);
  }

  /** Until the app is closed. The next Show the Log follows it again. */
  async #follow(log: Log, app: PhoneApp): Promise<void> {
    log.follows = true;
    try {
      const fleet = await this.#fleet.connect();
      while (this.#logs.get(app.id) === log) {
        for (const line of news(await read(fleet, app), log.last)) {
          log.channel[LEVELS[line.level] ?? "info"](`${line.tag}: ${line.message}`);
          log.last = line;
        }
        await sleep(POLL);
      }
    } catch (error) {
      if (!(error instanceof EmuFleetError)) throw error;
      if (this.#logs.get(app.id) === log) log.channel.info(`The log ends here: ${error.message}`);
    } finally {
      log.follows = false;
    }
  }

  dispose(): void {
    const logs = [...this.#logs.values()];
    this.#logs.clear();
    for (const { channel } of logs) channel.dispose();
  }
}

function read(fleet: EmuFleet, app: PhoneApp): Promise<Line[]> {
  const args = { app_id: app.id, action: "logs", arguments: { level: "verbose", limit: LINES } };
  return fleet.tool("control_computer_app", args);
}
