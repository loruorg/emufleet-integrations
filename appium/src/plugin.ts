import { BasePlugin } from "@appium/base-plugin";
import { EmuFleet } from "@emufleet/client";
import { connect, disconnect, findAdb } from "./adb.ts";
import { adbPort, takeRequest, useApp, type Request, type W3CCapabilities } from "./capabilities.ts";
import { prepare, type End } from "./phone.ts";

type Next = () => Promise<unknown>;

/** Appium makes one instance for each session, and keeps it until the session ends. */
export class EmuFleetPlugin extends BasePlugin {
  /** Undoes what this session started, at its end. The last step comes first. */
  #ends: End[] = [];

  async createSession(next: Next, _driver: unknown, ...args: unknown[]): Promise<unknown> {
    const caps = args.find((arg): arg is W3CCapabilities => typeof arg === "object" && arg !== null && ("alwaysMatch" in arg || "firstMatch" in arg));
    const request = caps ? takeRequest(caps) : null;
    if (!caps || !request) return await next();
    try {
      await this.#open(request, caps);
      const result = await next();
      if (typeof result === "object" && result !== null && "error" in result && result.error) await this.#stop();
      return result;
    } catch (error) {
      await this.#stop();
      throw error;
    }
  }

  async #open(request: Request, caps: W3CCapabilities): Promise<void> {
    const adb = findAdb();
    const port = adbPort(caps);
    const fleet = await EmuFleet.connect();
    const ends: End[] = request.keepRunning ? [] : this.#ends;
    const { id } = await prepare(fleet, request, ends);
    const { app, address, wasOpen } = await fleet.openForAdb(id);
    if (!wasOpen) ends.push(async () => (await fleet.reconnect()).closeApp(id));
    this.log.info(`${app.name} is open in EmuFleet at ${address}`);
    await connect(adb, address, port);
    this.#ends.push(() => disconnect(adb, address, port));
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
