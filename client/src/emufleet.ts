import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { App } from "./app.ts";
import { EmuFleetError } from "./error.ts";
import type { Phone, PhoneModel, PhoneValues, Route, Values } from "./phone.ts";
import { dataDir, readSettings, type Settings } from "./settings.ts";

const APP_OFF = "EmuFleet is not running, or its local API is off. Open EmuFleet and turn on the local API in Connect.";
const TOO_OLD = "This needs EmuFleet 0.4.0 or later. Update EmuFleet, or get it from https://emufleet.com/download.";
const PROBE_TIMEOUT = 5_000;
/** The longest call of the API opens an app for the first time, which has no limit of its own. */
const CALL_TIMEOUT = 280_000;

export interface Connection {
  /** EmuFleet's data folder. The default is the one of this user. */
  dataDir?: string;
}

/** The running EmuFleet app, through its local API. */
export class EmuFleet {
  readonly settings: Settings;
  readonly url: string;
  readonly #options: Connection;

  private constructor(settings: Settings, options: Connection) {
    this.settings = settings;
    this.#options = options;
    this.url = `http://127.0.0.1:${settings.port}`;
  }

  /** Fails when the app is off, or when another program has its port. */
  static async connect(options: Connection = {}): Promise<EmuFleet> {
    const fleet = new EmuFleet(readSettings(options.dataDir ?? dataDir()), options);
    await fleet.#prove();
    return fleet;
  }

  /** The app as it is now, some time later: another port, another token, or gone. */
  reconnect(): Promise<EmuFleet> {
    return EmuFleet.connect(this.#options);
  }

  /** The server proves that it holds the token before it gets the token. */
  async #prove(): Promise<void> {
    const nonce = randomBytes(32).toString("hex");
    let answer: unknown;
    try {
      const response = await fetch(`${this.url}/v1/proof?nonce=${nonce}`, { signal: AbortSignal.timeout(PROBE_TIMEOUT) });
      answer = await response.json();
    } catch {
      throw new EmuFleetError("off", APP_OFF);
    }
    const proof = typeof answer === "object" && answer !== null && "proof" in answer ? String(answer.proof) : "";
    const expected = createHash("sha256").update(`emufleet-proof\0${nonce}\0${this.settings.token}`).digest();
    const given = Buffer.from(proof, "hex");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new EmuFleetError(
        "untrusted",
        `The program on port ${this.settings.port} is not this EmuFleet. Close it, or choose another port in EmuFleet under Connect.`,
      );
    }
  }

  /** A request with the token. The caller reads the status. */
  async post(path: string, body: string, headers: Record<string, string> = {}, timeout = CALL_TIMEOUT): Promise<Response> {
    try {
      return await fetch(`${this.url}${path}`, {
        method: "POST",
        headers: { ...headers, authorization: `Bearer ${this.settings.token}`, "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new EmuFleetError("timeout", `EmuFleet did not answer in ${timeout / 1000} seconds.`);
      }
      throw new EmuFleetError("off", APP_OFF);
    }
  }

  /** Runs one tool of the API: https://github.com/loruorg/emufleet/blob/main/docs/api.md */
  async tool<T = unknown>(name: string, args: Record<string, unknown> = {}, timeout = CALL_TIMEOUT): Promise<T> {
    const response = await this.post(`/v1/tools/${name}`, JSON.stringify(args), {}, timeout);
    const answer = (await response.json()) as T & { error?: { kind: string; message: string } };
    if (!response.ok) {
      const { kind = "failed", message = `EmuFleet answered ${response.status}.` } = answer?.error ?? {};
      if (message.startsWith("Unknown tool")) throw new EmuFleetError("old", TOO_OLD);
      throw new EmuFleetError(kind, message);
    }
    return answer;
  }

  async apps(): Promise<App[]> {
    return (await this.tool<{ apps: App[] }>("list_computer_apps")).apps;
  }

  /** Puts the files of one app on a phone. Without a phone it goes to the one that was used last. */
  async addApp(path: string, phoneId?: string): Promise<App> {
    return (await this.tool<{ app: App }>("add_computer_app", { paths: [path], ...(phoneId && { phone_id: phoneId }) })).app;
  }

  /** Opens an app, or brings its window to the front. Returns when the app is on the screen. */
  openApp(id: string): Promise<App> {
    return this.tool("open_computer_app", { app_id: id });
  }

  /**
   * Opens an app so that adb can connect to it. EmuFleet keeps the address of an app. `key` is the id, the name or the
   * package of the app.
   */
  async openForAdb(key: string): Promise<{ app: App; address: string; wasOpen: boolean }> {
    const before = await this.tool<App>("update_computer_app", { app_id: key, adb: true });
    const wasOpen = before.state === "running";
    // adb can connect only after a new start.
    if (wasOpen && before.needsRestart) await this.closeApp(before.id);
    const app = await this.openApp(before.id);
    if (!app.adbAddress) throw new EmuFleetError("failed", `${app.name} got no address for adb.`);
    return { app, address: app.adbAddress, wasOpen };
  }

  async closeApp(id: string): Promise<void> {
    await this.tool("close_computer_app", { app_id: id });
  }

  /** There is always at least one. */
  async phones(): Promise<Phone[]> {
    return (await this.tool<{ phones: Phone[] }>("list_phones")).phones;
  }

  async phoneModels(): Promise<PhoneModel[]> {
    return (await this.tool<{ models: PhoneModel[] }>("list_phone_models")).models;
  }

  /** The values of these groups, such as `battery`. */
  phoneValues(id: string, groups: string[]): Promise<PhoneValues> {
    return this.tool("get_phone", { phone_id: id, groups });
  }

  /** Values of a phone by group. Open apps of the phone see most of them at once. */
  async changePhone(id: string, device: Values): Promise<void> {
    await this.tool("update_phone", { phone_id: id, device });
  }

  async routes(): Promise<Route[]> {
    const { proxies, vpns } = await this.tool<{ proxies: Route[]; vpns: Route[] }>("list_routes");
    return [...proxies, ...vpns];
  }
}
