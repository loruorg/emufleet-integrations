import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isActive, type Device } from "./device.ts";
import { EmuFleetError } from "./error.ts";
import { dataDir, readSettings, type Settings } from "./settings.ts";

const APP_OFF = "EmuFleet is not running, or its local API is off. Open EmuFleet and turn on the local API in Connect.";
const PROBE_TIMEOUT = 5_000;
/** The longest call of the API is an app install, which has no limit of its own. */
const CALL_TIMEOUT = 280_000;
const BOOT_POLL = 1_000;
const RECONNECT_POLL = 500;
const RECONNECT_TIMEOUT = 60_000;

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
  async post(path: string, body: string, headers: Record<string, string> = {}): Promise<Response> {
    try {
      return await fetch(`${this.url}${path}`, {
        method: "POST",
        headers: { ...headers, authorization: `Bearer ${this.settings.token}`, "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(CALL_TIMEOUT),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new EmuFleetError("timeout", `EmuFleet did not answer in ${CALL_TIMEOUT / 1000} seconds.`);
      }
      throw new EmuFleetError("off", APP_OFF);
    }
  }

  /** Runs one tool of the API: https://github.com/loruorg/emufleet/blob/main/docs/api.md */
  async tool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const response = await this.post(`/v1/tools/${name}`, JSON.stringify(args));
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

  /** Puts a running device back to a checkpoint, and waits until it answers again. */
  async loadCheckpoint(key: string, name: string): Promise<void> {
    await this.tool("load_snapshot", { device_id: key, name });
    // adb loses the device for a moment, because the loaded state knows nothing of the connection.
    const deadline = Date.now() + RECONNECT_TIMEOUT;
    while (!(await this.#answers(key))) {
      if (Date.now() > deadline) {
        throw new EmuFleetError("timeout", `The device did not answer after the checkpoint ${name} was loaded.`);
      }
      await sleep(RECONNECT_POLL);
    }
  }

  async #answers(key: string): Promise<boolean> {
    try {
      const { exit_code } = await this.tool<{ exit_code: number }>("shell", { device_id: key, command: "true", timeout_seconds: 5 });
      return exit_code === 0;
    } catch (error) {
      if (error instanceof EmuFleetError && error.kind !== "off") return false;
      throw error;
    }
  }

  stop(key: string): Promise<Device> {
    return this.tool("stop_device", { device_id: key });
  }
}
