import { BasePlugin } from "@appium/base-plugin";
import { EmuFleet } from "@emufleet/client";
import { connect, disconnect, findAdb } from "./adb.ts";
import { adbPort, takeRequest, useApp, type Request, type W3CCapabilities } from "./capabilities.ts";
import { prepare, type End } from "./phone.ts";

type Next = () => Promise<unknown>;

/**
 * What undoes each session at its end, by the id of the session. A plugin object cannot keep it: Appium 3 has one object
 * for all sessions that start at the same time, and gives only the first of them that object for its end.
 */
const ENDS = new Map<string, End[]>();

export class EmuFleetPlugin extends BasePlugin {
  async createSession(next: Next, _driver: unknown, ...args: unknown[]): Promise<unknown> {
    const caps = args.find((arg): arg is W3CCapabilities => typeof arg === "object" && arg !== null && ("alwaysMatch" in arg || "firstMatch" in arg));
    const request = caps ? takeRequest(caps) : null;
    if (!caps || !request) return await next();
    const ends: End[] = [];
    try {
      await this.#open(request, caps, ends);
      const result = await next();
      const id = sessionId(result);
      if (id === null) await this.#stop(ends);
      else ENDS.set(id, ends);
      return result;
    } catch (error) {
      await this.#stop(ends);
      throw error;
    }
  }

  async #open(request: Request, caps: W3CCapabilities, ends: End[]): Promise<void> {
    const adb = findAdb();
    const port = adbPort(caps);
    const fleet = await EmuFleet.connect();
    const undone: End[] = request.keepRunning ? [] : ends;
    const { id } = await prepare(fleet, request, undone);
    const { app, address, wasOpen } = await fleet.openForAdb(id);
    if (!wasOpen) undone.push(async () => (await fleet.reconnect()).closeApp(id));
    this.log.info(`${app.name} is open in EmuFleet at ${address}`);
    await connect(adb, address, port);
    ends.push(() => disconnect(adb, address, port));
    useApp(caps, address);
  }

  async deleteSession(next: Next, _driver: unknown, id: string): Promise<unknown> {
    try {
      return await next();
    } finally {
      await this.#end(id);
    }
  }

  /** Appium calls this when a session ends without `deleteSession`, for example after its idle timeout. */
  async onUnexpectedShutdown(driver: { sessionId?: string | null }): Promise<void> {
    await this.#end(driver.sessionId ?? "");
  }

  async #end(id: string): Promise<void> {
    const ends = ENDS.get(id) ?? [];
    ENDS.delete(id);
    await this.#stop(ends);
  }

  /** The last step comes first. */
  async #stop(ends: End[]): Promise<void> {
    for (const end of ends.toReversed()) {
      try {
        await end();
      } catch (error) {
        this.log.warn(`EmuFleet did not end what the session started: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

/** Appium answers a new session with its id first. Null when there is none. */
function sessionId(result: unknown): string | null {
  const value = typeof result === "object" && result !== null && "value" in result ? result.value : null;
  return Array.isArray(value) && typeof value[0] === "string" ? value[0] : null;
}
