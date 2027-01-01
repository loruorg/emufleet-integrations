import { EmuFleetError, type Values } from "@emufleet/client";

const PREFIX = "emufleet:";

export type Capabilities = Record<string, unknown>;

export interface W3CCapabilities {
  alwaysMatch?: Capabilities;
  firstMatch?: Capabilities[];
}

/** What a session asks of EmuFleet. */
export interface Request {
  /** The id, the name or the package of an app in EmuFleet, or the path of an app file. */
  app: string;
  /** The name or the id of a phone, or a model for a new one. Null: the phone that the app is on. */
  phone: string | null;
  /** For a new phone: two letters. Null: the country of this computer, or of the route. */
  country: string | null;
  /** For a new phone: the name or the id of a proxy or VPN in EmuFleet. Null: the connection of this computer. */
  route: string | null;
  /** What the apps of the phone read during the session, by group. */
  values: Values;
  keepRunning: boolean;
}

/** The groups of a phone that a session can change. Each is a capability with the names of `update_phone`. */
const GROUPS = ["place", "battery", "network"];
const NAMES = ["app", "phone", "country", "route", ...GROUPS, "keepRunning"];

/** The capabilities of emulators, which EmuFleet had before 0.4, with what to use now. */
const GONE: Record<string, string> = {
  device: `Use ${PREFIX}app with the name of an app or the path of an APK, and ${PREFIX}phone for the phone that it runs on.`,
  checkpoint: `Use ${PREFIX}phone with a model, such as google-pixel-8, for a session that begins with a new phone.`,
  headless: "An app opens in a window of its own. On a machine without a screen, start EmuFleet below xvfb-run.",
  bootTimeout: "An app opens in seconds. Take the capability out.",
};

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
  // In the order of the list, so that `device` comes first: its text says the most.
  const gone = Object.keys(GONE).find((name) => names.includes(name));
  if (gone) throw new EmuFleetError("invalid", `EmuFleet has no emulators any more, so there is no ${PREFIX}${gone}. ${GONE[gone]}`);
  const unknown = names.find((name) => !NAMES.includes(name));
  if (unknown) throw new EmuFleetError("invalid", `There is no capability ${PREFIX}${unknown}. Use ${NAMES.map((name) => PREFIX + name).join(", ")}.`);

  const text = (name: string, want: string): string | null => {
    const value = found[name] ?? null;
    if (value !== null && (typeof value !== "string" || !value)) throw wrong(name, want);
    return value;
  };
  const anApp = "the name of an app in EmuFleet or the path of an APK";
  const app = text("app", anApp);
  if (app === null) throw wrong("app", anApp);
  const phone = text("phone", "the name of a phone in EmuFleet, or a model such as google-pixel-8");
  const country = text("country", "two letters, such as DE");
  const route = text("route", "the name of a proxy or VPN in EmuFleet");
  if (phone === null && (country ?? route) !== null) throw onlyNew(country === null ? "route" : "country");

  const values: Values = {};
  for (const group of GROUPS.filter((name) => names.includes(name))) {
    const value = found[group];
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw wrong(group, `an object, such as ${EXAMPLES[group]}`);
    values[group] = value;
  }
  const { keepRunning = false } = found;
  if (typeof keepRunning !== "boolean") throw wrong("keepRunning", "true or false");
  return { app, phone, country, route, values, keepRunning };
}

const EXAMPLES: Record<string, string> = {
  place: '{"latitude": 48.14, "longitude": 11.58}',
  battery: '{"percent": 15}',
  network: '{"kind": "none"}',
};

/** Another country or route changes more of a phone than a session can bring back. */
export function onlyNew(name: "country" | "route"): EmuFleetError {
  return new EmuFleetError("invalid", `${PREFIX}${name} is for a new phone. Give ${PREFIX}phone a model, such as google-pixel-8.`);
}

/** Points the driver at the app. It is a device of its own for adb. */
export function useApp(caps: W3CCapabilities, address: string): void {
  const always = (caps.alwaysMatch ??= {});
  for (const set of [always, ...(caps.firstMatch ?? [])]) {
    for (const name of ["appium:udid", "appium:avd"]) delete set[name];
  }
  always["appium:udid"] = address;
}

/** The driver asks the adb server at this port, whatever `ANDROID_ADB_SERVER_PORT` says. */
const DEFAULT_ADB_PORT = 5037;

/** The port of the adb server that the driver uses. */
export function adbPort(caps: W3CCapabilities): number {
  const sets = [caps.alwaysMatch ?? {}, ...(caps.firstMatch ?? [])];
  const port = sets.map((set) => set["appium:adbPort"]).find((value) => value !== undefined);
  return typeof port === "number" ? port : DEFAULT_ADB_PORT;
}
