import { ADB_SERVER_PORT, EmuFleetError, serial, type Device } from "@emufleet/client";

const PREFIX = "emufleet:";

export type Capabilities = Record<string, unknown>;

export interface W3CCapabilities {
  alwaysMatch?: Capabilities;
  firstMatch?: Capabilities[];
}

export interface Request {
  /** The id or the name of the device. */
  device: string;
  headless: boolean;
  /** A checkpoint of the device that is loaded before the session. */
  checkpoint: string | null;
  bootTimeout: number;
  keepRunning: boolean;
}

const DEFAULTS = { headless: false, checkpoint: null, bootTimeout: 300, keepRunning: false };
const NAMES = ["device", ...Object.keys(DEFAULTS)];

function wrong(name: string, want: string): EmuFleetError {
  return new EmuFleetError("invalid", `The capability ${PREFIX}${name} must be ${want}.`);
}

/**
 * Takes the `emufleet:` capabilities out of the request, because a driver does not know them. Null when
 * the session does not ask for an EmuFleet device.
 */
export function takeRequest(caps: W3CCapabilities): Request | null {
  const found: Capabilities = {};
  for (const set of [caps.alwaysMatch ?? {}, ...(caps.firstMatch ?? [])]) {
    for (const key of Object.keys(set).filter((name) => name.startsWith(PREFIX))) {
      found[key.slice(PREFIX.length)] ??= set[key];
      delete set[key];
    }
  }
  const names = Object.keys(found);
  if (names.length === 0) return null;
  const unknown = names.find((name) => !NAMES.includes(name));
  if (unknown) throw new EmuFleetError("invalid", `There is no capability ${PREFIX}${unknown}. Use ${NAMES.map((n) => PREFIX + n).join(", ")}.`);

  const { device, headless, checkpoint, bootTimeout, keepRunning } = { ...DEFAULTS, ...found } as Record<string, unknown>;
  if (typeof device !== "string" || !device) throw wrong("device", "the name or the id of a device in EmuFleet");
  if (typeof headless !== "boolean") throw wrong("headless", "true or false");
  if (checkpoint !== null && typeof checkpoint !== "string") throw wrong("checkpoint", "the name of a checkpoint");
  if (typeof bootTimeout !== "number" || bootTimeout <= 0) throw wrong("bootTimeout", "a number of seconds");
  if (typeof keepRunning !== "boolean") throw wrong("keepRunning", "true or false");
  return { device, headless, checkpoint, bootTimeout, keepRunning };
}

/** Points the driver at the device. EmuFleet's adb server is not the one that Appium uses by default. */
export function useDevice(caps: W3CCapabilities, device: Device): void {
  for (const set of caps.firstMatch ?? []) {
    delete set["appium:udid"];
    delete set["appium:adbPort"];
    delete set["appium:avd"];
  }
  const always = (caps.alwaysMatch ??= {});
  delete always["appium:avd"];
  always["appium:udid"] = serial(device);
  always["appium:adbPort"] = ADB_SERVER_PORT;
}
