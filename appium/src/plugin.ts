import { BasePlugin } from "@appium/base-plugin";
import { EmuFleet, isActive } from "@emufleet/client";
import { adbIn, connect, disconnect } from "./adb.ts";
import { adbPort, takeRequest, useApp, useDevice, type AppRequest, type DeviceRequest, type W3CCapabilities } from "./capabilities.ts";

type Next = () => Promise<unknown>;

/** Appium makes one instance for each session, and keeps it until the session ends. */
export class EmuFleetPlugin extends BasePlugin {
  /** Undoes what this session started, at its end. The last step comes first. */
  #ends: (() => Promise<unknown>)[] = [];

  async createSession(next: Next, _driver: unknown, ...args: unknown[]): Promise<unknown> {
    const caps = args.find((arg): arg is W3CCapabilities => typeof arg === "object" && arg !== null && ("alwaysMatch" in arg || "firstMatch" in arg));
    const request = caps ? takeRequest(caps) : null;
    if (!caps || !request) return await next();

    const fleet = await EmuFleet.connect();
    // The drivers need an Android SDK. EmuFleet has one, so no other is necessary.
    if (!process.env["ANDROID_HOME"] && !process.env["ANDROID_SDK_ROOT"]) process.env["ANDROID_HOME"] = fleet.settings.sdk;
    const sdk = process.env["ANDROID_HOME"] || process.env["ANDROID_SDK_ROOT"] || fleet.settings.sdk;
    try {
      if ("app" in request) await this.#openApp(fleet, request, caps, sdk);
      else await this.#startDevice(fleet, request, caps);
      const result = await next();
      if (typeof result === "object" && result !== null && "error" in result && result.error) await this.#stop();
      return result;
    } catch (error) {
      await this.#stop();
      throw error;
    }
  }

  async #startDevice(fleet: EmuFleet, request: DeviceRequest, caps: W3CCapabilities): Promise<void> {
    const before = await fleet.device(request.device);
    if (!isActive(before) && !request.keepRunning) this.#ends.push(async () => await (await EmuFleet.connect()).stop(before.id));
    this.log.info(`Starting ${before.display_name} in EmuFleet`);
    let device = await fleet.boot(before.id, { headless: request.headless, timeoutSeconds: request.bootTimeout });
    if (request.checkpoint) device = await fleet.loadCheckpoint(device.id, request.checkpoint, { headless: request.headless });
    useDevice(caps, device);
  }

  async #openApp(fleet: EmuFleet, request: AppRequest, caps: W3CCapabilities, sdk: string): Promise<void> {
    const adb = adbIn(sdk);
    const port = adbPort(caps);
    const { app, address, wasOpen } = await fleet.openForAdb(request.app);
    if (!wasOpen && !request.keepRunning) this.#ends.push(async () => await (await EmuFleet.connect()).closeApp(app.id));
    this.log.info(`${app.name} is open in EmuFleet at ${address}`);
    await connect(adb, address, port);
    this.#ends.push(async () => await disconnect(adb, address, port));
    useApp(caps, address);
  }

  async deleteSession(next: Next): Promise<unknown> {
    try {
      return await next();
    } finally {
      await this.#stop();
    }
  }

  /** Appium calls this when a session ends without `deleteSession`, for example after its idle timeout. */
  async onUnexpectedShutdown(): Promise<void> {
    await this.#stop();
  }

  async #stop(): Promise<void> {
    for (const end of this.#ends.splice(0).reverse()) {
      try {
        await end();
      } catch (error) {
        this.log.warn(`EmuFleet did not end what the session started: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
