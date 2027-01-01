import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { EmuFleetError } from "@emufleet/client";

const run = promisify(execFile);
const TIMEOUT = 20_000;
const TRIES = 3;
const PAUSE = 500;

/** The adb that the driver uses too, from the same variables. */
export function findAdb(env: NodeJS.ProcessEnv = process.env): string {
  const sdk = env["ANDROID_HOME"] || env["ANDROID_SDK_ROOT"];
  const help = "Set ANDROID_HOME to an Android SDK with platform-tools. The driver of Appium needs it too.";
  if (!sdk) throw new EmuFleetError("not_set_up", `ANDROID_HOME is not set. ${help}`);
  const adb = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  if (existsSync(adb)) return adb;
  throw new EmuFleetError("not_set_up", `There is no adb in ${sdk}. ${help}`);
}

/**
 * The first call starts the server of adb. When two sessions do that at the same time, one of them fails, and its next
 * try finds the server of the other.
 */
async function call(adb: string, port: number, ...args: string[]): Promise<string> {
  for (let tries = 1; ; tries += 1) {
    try {
      return (await run(adb, ["-P", String(port), ...args], { timeout: TIMEOUT })).stdout;
    } catch (error) {
      if (tries === TRIES) throw error;
      await sleep(PAUSE);
    }
  }
}

/** adb says in words that it did not connect, and still ends without an error. */
export async function connect(adb: string, address: string, port: number): Promise<void> {
  const answer = await call(adb, port, "connect", address);
  if (!/^(already )?connected to/m.test(answer)) {
    throw new EmuFleetError("failed", `adb could not connect to ${address}: ${answer.trim()}`);
  }
}

export async function disconnect(adb: string, address: string, port: number): Promise<void> {
  await call(adb, port, "disconnect", address);
}
