import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isAppFile, type ComputerApp } from "./computer-app.ts";
import { isActive, type Device } from "./device.ts";
import { EmuFleetError } from "./error.ts";
import { dataDir, readSettings, type Settings } from "./settings.ts";

const APP_OFF = "EmuFleet is not running, or its local API is off. Open EmuFleet and turn on the local API in Connect.";
const PROBE_TIMEOUT = 5_000;
/** The longest call of the API is an app install, which has no limit of its own. */
const CALL_TIMEOUT = 280_000;
const BOOT_POLL = 1_000;
const LOAD_TIMEOUT = 120_000;
const ANSWER_POLL = 500;
/** A device answers about a second after a load. */
const ANSWER_TIMEOUT = 15_000;

export interface Connection {
  /** EmuFleet's data folder. The default is the one of this user. */
  dataDir?: string;
}

/** The running EmuFleet app, through its local API. */
export class EmuFleet {
  readonly settings: Settings;
  readonly url: string;

  private constructor(settings: Settings) {
    this.settings = settings;
    this.url = `http://127.0.0.1:${settings.port}`;
  }

  /** Fails when the app is off, or when another program has its port. */
  static async connect(options: Connection = {}): Promise<EmuFleet> {
    const fleet = new EmuFleet(readSettings(options.dataDir ?? dataDir()));
    await fleet.#prove();
    return fleet;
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
      throw new EmuFleetError(kind, message);
    }
    return answer;
  }

  devices(): Promise<Device[]> {
    return this.tool("list_devices");
  }

  /** `key` is the id or the name of a device. */
  device(key: string): Promise<Device> {
    return this.tool("get_device", { device_id: key });
  }

  /** Starts the device when it is off, and waits until Android is ready. */
  async boot(key: string, options: { headless?: boolean; timeoutSeconds?: number } = {}): Promise<Device> {
    const { headless = false, timeoutSeconds = 300 } = options;
    const deadline = Date.now() + timeoutSeconds * 1000;
    let device = await this.device(key);
    if (!isActive(device)) device = await this.tool<Device>("start_device", { device_id: device.id, headless });
    while (device.status !== "running") {
      if (!isActive(device)) {
        throw new EmuFleetError("boot_failed", device.error_message ?? `${device.display_name} stopped during its boot.`);
      }
      if (Date.now() > deadline) {
        throw new EmuFleetError("timeout", `${device.display_name} did not start in ${timeoutSeconds} seconds.`);
      }
      await sleep(BOOT_POLL);
      device = await this.device(device.id);
    }
    return device;
  }

  /**
   * Puts a device back to a checkpoint, and waits until it answers again. The Android emulator sometimes hangs or ends
   * while it loads one. A second load wakes a device that hangs, and a restart brings back one that ended.
   */
  async loadCheckpoint(key: string, name: string, options: { headless?: boolean } = {}): Promise<Device> {
    const { id, display_name } = await this.device(key);
    for (const restart of [false, false, true]) {
      if (restart) await this.#restart(id, options);
      if (await this.#load(id, name)) return this.device(id);
    }
    throw new EmuFleetError("timeout", `${display_name} does not answer after the checkpoint ${name}. Save the checkpoint again in EmuFleet.`);
  }

  /** False when the emulator failed. A load that EmuFleet refuses, such as of an unknown checkpoint, throws. */
  async #load(id: string, name: string): Promise<boolean> {
    try {
      await this.tool("load_snapshot", { device_id: id, name }, LOAD_TIMEOUT);
    } catch (error) {
      if (error instanceof EmuFleetError && (error.kind === "not_running" || error.kind === "timeout")) return false;
      throw error;
    }
    // adb loses the device for a moment, because the loaded state knows nothing of the connection.
    const deadline = Date.now() + ANSWER_TIMEOUT;
    while (Date.now() < deadline) {
      if (await this.#answers(id)) return true;
      await sleep(ANSWER_POLL);
    }
    return false;
  }

  async #answers(id: string): Promise<boolean> {
    try {
      const { exit_code } = await this.tool<{ exit_code: number }>("shell", { device_id: id, command: "true", timeout_seconds: 5 });
      return exit_code === 0;
    } catch (error) {
      if (error instanceof EmuFleetError && error.kind !== "off") return false;
      throw error;
    }
  }

  async #restart(id: string, options: { headless?: boolean }): Promise<void> {
    try {
      await this.stop(id);
    } catch (error) {
      // An emulator that ended cannot be stopped. The start below is what counts.
      if (!(error instanceof EmuFleetError) || error.kind === "off") throw error;
    }
    await this.boot(id, options);
  }

  /**
   * Opens an app that runs on this computer, so that adb can connect to it. `key` is the id, the name or the package of an
   * app in EmuFleet, or the path of an app file, which is added first. EmuFleet keeps the address of an app.
   */
  async openForAdb(key: string): Promise<{ app: ComputerApp; address: string; wasOpen: boolean }> {
    const id = isAppFile(key) ? (await this.tool<{ app: ComputerApp }>("add_computer_app", { paths: [key] })).app.id : key;
    const before = await this.tool<ComputerApp>("update_computer_app", { app_id: id, adb: true });
    const wasOpen = before.state === "running";
    // adb can connect only after a new start.
    if (wasOpen && before.needsRestart) await this.closeApp(before.id);
    const app = await this.tool<ComputerApp>("open_computer_app", { app_id: before.id });
    if (!app.adbAddress) throw new EmuFleetError("failed", `${app.name} has no address for adb. It opens in an emulator, so use emufleet:device.`);
    return { app, address: app.adbAddress, wasOpen };
  }

  closeApp(key: string): Promise<unknown> {
    return this.tool("close_computer_app", { app_id: key });
  }

  stop(key: string): Promise<Device> {
    return this.tool("stop_device", { device_id: key });
  }
}
