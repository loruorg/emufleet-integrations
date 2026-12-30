import { ADB_SERVER_PORT, serial, type Device } from "@emufleet/client";
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import * as vscode from "vscode";

/** `12-30 10:26:11.480  1234  1250 I ActivityManager: Start proc` */
const LINE = /^\S+ \S+\s+(\d+)\s+\d+ ([VDIWEFA]) (.*)$/;
const START = "500";

type Level = "trace" | "debug" | "info" | "warn" | "error";
const LEVELS: Record<string, Level> = { V: "trace", D: "debug", I: "info", W: "warn", E: "error", F: "error", A: "error" };

interface Log {
  channel: vscode.LogOutputChannel;
  adb: ChildProcess | null;
}

/** One output channel for each device. The level menu and the filter of the Output view work on it. */
export class Logs implements vscode.Disposable {
  readonly #logs = new Map<string, Log>();

  show(device: Device, sdk: string): void {
    let log = this.#logs.get(device.id);
    if (!log) {
      log = { channel: vscode.window.createOutputChannel(`${device.display_name} Log`, { log: true }), adb: null };
      this.#logs.set(device.id, log);
    }
    log.channel.show(true);
    if (!log.adb) this.#follow(log, device, sdk);
  }

  #follow(log: Log, device: Device, sdk: string): void {
    const adb = spawn(join(sdk, "platform-tools", "adb"), ["-s", serial(device), "logcat", "-v", "threadtime", "-T", START], {
      env: { ...process.env, ANDROID_ADB_SERVER_PORT: String(ADB_SERVER_PORT) },
      stdio: ["ignore", "pipe", "ignore"],
    });
    log.adb = adb;
    createInterface({ input: adb.stdout }).on("line", (line) => {
      const [, pid, level = "", text] = LINE.exec(line) ?? [];
      if (text) log.channel[LEVELS[level] ?? "info"](`${pid} ${text}`);
    });
    adb.once("error", (error) => log.channel.error(`adb did not start: ${error.message}`));
    // The device stopped. The next Show the Log follows it again.
    adb.once("close", () => {
      log.adb = null;
    });
  }

  dispose(): void {
    for (const { channel, adb } of this.#logs.values()) {
      adb?.kill();
      channel.dispose();
    }
  }
}
