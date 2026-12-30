import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { EmuFleetError } from "./error.ts";

const DEFAULT_PORT = 47321;

/** The parts of the computer that decide where EmuFleet keeps its data. */
export interface Host {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}

export interface Settings {
  port: number;
  token: string;
  /** The Android SDK folder that EmuFleet manages. */
  sdk: string;
}

export function thisHost(): Host {
  return { platform: process.platform, env: process.env, home: homedir() };
}

/** The folder where EmuFleet keeps its token, settings, SDK and devices. */
export function dataDir(host: Host = thisHost()): string {
  const { platform, env, home } = host;
  if (env["EMUFLEET_DATA_DIR"]) return env["EMUFLEET_DATA_DIR"];
  if (platform === "darwin") return join(home, "Library", "Application Support", "emufleet");
  if (platform === "win32") return join(env["LOCALAPPDATA"] || join(home, "AppData", "Local"), "com.emufleet.desktop");
  return join(env["XDG_DATA_HOME"] || join(home, ".local", "share"), "emufleet");
}

function readConfig(dir: string): Record<string, unknown> {
  try {
    const config: unknown = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
    return typeof config === "object" && config !== null ? { ...config } : {};
  } catch {
    // The app writes the file at the first change of a setting. Until then the defaults hold.
    return {};
  }
}

/** Read at each connection, because the app can change the port and the token at any time. */
export function readSettings(dir: string = dataDir()): Settings {
  let token: string;
  try {
    token = readFileSync(join(dir, "api-token"), "utf8").trim();
  } catch {
    throw new EmuFleetError(
      "not_set_up",
      "EmuFleet has no API token on this computer. Install EmuFleet from https://emufleet.com/download, open it, and turn on the local API in Connect.",
    );
  }
  const config = readConfig(dir);
  const api = config["api"];
  const port = typeof api === "object" && api !== null && "port" in api ? Number(api.port) : DEFAULT_PORT;
  const sdk = config["sdk_path"];
  return {
    port: Number.isInteger(port) ? port : DEFAULT_PORT,
    token,
    sdk: typeof sdk === "string" && sdk ? sdk : join(dir, "sdk"),
  };
}
