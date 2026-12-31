import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { EmuFleetError } from "@emufleet/client";

const run = promisify(execFile);
const TIMEOUT = 20_000;

/** The adb of the SDK that the driver uses too. */
export function adbIn(sdk: string): string {
  const adb = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  if (existsSync(adb)) return adb;
  throw new EmuFleetError("not_set_up", `There is no adb in ${sdk}. Set ANDROID_HOME to an Android SDK with platform-tools.`);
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
