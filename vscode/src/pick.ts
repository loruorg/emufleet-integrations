import type { Device } from "@emufleet/client";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";

/**
 * The device that a command works on: the one of the menu, the only one, or the one that the user
 * chooses. Undefined when the user closes the list.
 */
export async function pickDevice(fleet: Fleet, given: unknown, fits: (device: Device) => boolean, none: string): Promise<Device | undefined> {
  const id = typeof given === "object" && given !== null && "id" in given ? given.id : undefined;
  const devices = await (await fleet.connect()).devices();
  const named = devices.find((device) => device.id === id);
  if (named) return named;
  const fitting = devices.filter(fits);
  if (fitting.length === 0) throw new Error(none);
  if (fitting.length === 1) return fitting[0];
  const items = fitting.map((device) => ({ label: device.display_name, description: `API ${device.api_level}`, device }));
  return (await vscode.window.showQuickPick(items, { placeHolder: "Choose a device" }))?.device;
}

export function pickRunning(fleet: Fleet, given: unknown): Promise<Device | undefined> {
  return pickDevice(fleet, given, (device) => device.status === "running", "No device is running. Start one first.");
}
