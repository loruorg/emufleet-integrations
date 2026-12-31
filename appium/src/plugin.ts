import { BasePlugin } from "@appium/base-plugin";
import { EmuFleet, isActive } from "@emufleet/client";
import { takeRequest, useDevice, type W3CCapabilities } from "./capabilities.ts";

type Next = () => Promise<unknown>;

/** Appium makes one instance for each session, and keeps it until the session ends. */
export class EmuFleetPlugin extends BasePlugin {
  /** The device that this session started, so that the end of the session stops it. */
  #started: string | null = null;

  async createSession(next: Next, _driver: unknown, ...args: unknown[]): Promise<unknown> {
    const caps = args.find((arg): arg is W3CCapabilities => typeof arg === "object" && arg !== null && ("alwaysMatch" in arg || "firstMatch" in arg));
    const request = caps ? takeRequest(caps) : null;
    if (!caps || !request) return await next();

    const fleet = await EmuFleet.connect();
    // The drivers need an Android SDK. EmuFleet has one, so no other is necessary.
    if (!process.env["ANDROID_HOME"] && !process.env["ANDROID_SDK_ROOT"]) process.env["ANDROID_HOME"] = fleet.settings.sdk;

    const before = await fleet.device(request.device);
    if (!isActive(before) && !request.keepRunning) this.#started = before.id;
    try {
      this.log.info(`Starting ${before.display_name} in EmuFleet`);
      let device = await fleet.boot(before.id, { headless: request.headless, timeoutSeconds: request.bootTimeout });
      if (request.checkpoint) device = await fleet.loadCheckpoint(device.id, request.checkpoint, { headless: request.headless });
      useDevice(caps, device);
      const result = await next();
      if (typeof result === "object" && result !== null && "error" in result && result.error) await this.#stop();
      return result;
    } catch (error) {
      await this.#stop();
      throw error;
    }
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
    const id = this.#started;
    if (!id) return;
    this.#started = null;
    try {
      await (await EmuFleet.connect()).stop(id);
    } catch (error) {
      this.log.warn(`EmuFleet did not stop the device: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
