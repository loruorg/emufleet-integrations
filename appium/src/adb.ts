import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { EmuFleetError } from "@emufleet/client";

const run = promisify(execFile);
const TIMEOUT = 20_000;

/** The adb that the driver uses too, from the same variables. */
export function findAdb(env: NodeJS.ProcessEnv = process.env): string {
  const sdk = env["ANDROID_HOME"] || env["ANDROID_SDK_ROOT"];
  const help = "Set ANDROID_HOME to an Android SDK with platform-tools. The driver of Appium needs it too.";
  if (!sdk) throw new EmuFleetError("not_set_up", `ANDROID_HOME is not set. ${help}`);
  const adb = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  if (existsSync(adb)) return adb;
  throw new EmuFleetError("not_set_up", `There is no adb in ${sdk}. ${help}`);
}

const onPort = (port: number | null): string[] => (port === null ? [] : ["-P", String(port)]);

/** adb says in words that it did not connect, and still ends without an error. */
export async function connect(adb: string, address: string, port: number | null): Promise<void> {
  const { stdout } = await run(adb, [...onPort(port), "connect", address], { timeout: TIMEOUT });
  if (!/^(already )?connected to/m.test(stdout)) {
    throw new EmuFleetError("failed", `adb could not connect to ${address}: ${stdout.trim()}`);
  }
}

export async function disconnect(adb: string, address: string, port: number | null): Promise<void> {
  await run(adb, [...onPort(port), "disconnect", address], { timeout: TIMEOUT });
}
