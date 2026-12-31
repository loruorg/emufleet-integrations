import { ADB_SERVER_PORT, EmuFleetError, serial, type Device } from "@emufleet/client";

const PREFIX = "emufleet:";

export type Capabilities = Record<string, unknown>;

export interface W3CCapabilities {
  alwaysMatch?: Capabilities;
  firstMatch?: Capabilities[];
}

/** A session on an emulator. */
export interface DeviceRequest {
  /** The id or the name of the device. */
  device: string;
  headless: boolean;
  /** A checkpoint of the device that is loaded before the session. */
  checkpoint: string | null;
  bootTimeout: number;
  keepRunning: boolean;
}

/** A session with an app that runs on this computer without an emulator. */
export interface AppRequest {
  /** The id, the name or the package of an app in EmuFleet, or the path of an app file. */
  app: string;
  keepRunning: boolean;
}

export type Request = DeviceRequest | AppRequest;

const DEVICE_DEFAULTS = { headless: false, checkpoint: null, bootTimeout: 300, keepRunning: false };
const DEVICE_NAMES = ["device", ...Object.keys(DEVICE_DEFAULTS)];
const APP_NAMES = ["app", "keepRunning"];

function wrong(name: string, want: string): EmuFleetError {
  return new EmuFleetError("invalid", `The capability ${PREFIX}${name} must be ${want}.`);
}

/**
 * Takes the `emufleet:` capabilities out of the request, because a driver does not know them. Null when
 * the session does not ask for EmuFleet.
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
  const known = names.includes("app") ? APP_NAMES : DEVICE_NAMES;
  const unknown = names.find((name) => !known.includes(name));
  if (unknown && names.includes("app") && DEVICE_NAMES.includes(unknown)) {
    throw new EmuFleetError("invalid", `${PREFIX}${unknown} is for emulators. Use ${PREFIX}app or ${PREFIX}device, not both.`);
  }
  if (unknown) throw new EmuFleetError("invalid", `There is no capability ${PREFIX}${unknown}. Use ${known.map((n) => PREFIX + n).join(", ")}.`);
  return names.includes("app") ? appRequest(found) : deviceRequest(found);
}

function appRequest(found: Capabilities): AppRequest {
  const { app, keepRunning = false } = found;
  if (typeof app !== "string" || !app) throw wrong("app", "the name of an app in EmuFleet or the path of an APK");
  if (typeof keepRunning !== "boolean") throw wrong("keepRunning", "true or false");
  return { app, keepRunning };
}

function deviceRequest(found: Capabilities): DeviceRequest {
  const { device, headless, checkpoint, bootTimeout, keepRunning } = { ...DEVICE_DEFAULTS, ...found } as Record<string, unknown>;
  if (typeof device !== "string" || !device) throw wrong("device", "the name or the id of a device in EmuFleet");
  if (typeof headless !== "boolean") throw wrong("headless", "true or false");
  if (checkpoint !== null && typeof checkpoint !== "string") throw wrong("checkpoint", "the name of a checkpoint");
  if (typeof bootTimeout !== "number" || bootTimeout <= 0) throw wrong("bootTimeout", "a number of seconds");
  if (typeof keepRunning !== "boolean") throw wrong("keepRunning", "true or false");
  return { device, headless, checkpoint, bootTimeout, keepRunning };
}

function drop(caps: W3CCapabilities, names: string[]): Capabilities {
  const always = (caps.alwaysMatch ??= {});
  for (const set of [always, ...(caps.firstMatch ?? [])]) {
    for (const name of names) delete set[`appium:${name}`];
  }
  return always;
}

/** Points the driver at the device. EmuFleet's adb server is not the one that Appium uses by default. */
export function useDevice(caps: W3CCapabilities, device: Device): void {
  const always = drop(caps, ["udid", "adbPort", "avd"]);
  always["appium:udid"] = serial(device);
  always["appium:adbPort"] = ADB_SERVER_PORT;
}

/** Points the driver at the app. It is a device of its own for adb. */
export function useApp(caps: W3CCapabilities, address: string): void {
  drop(caps, ["udid", "avd"])["appium:udid"] = address;
}

/** The port of the adb server that the session names. */
export function adbPort(caps: W3CCapabilities): number | null {
  const sets = [caps.alwaysMatch ?? {}, ...(caps.firstMatch ?? [])];
  const port = sets.map((set) => set["appium:adbPort"]).find((value) => value !== undefined);
  return typeof port === "number" ? port : null;
}
