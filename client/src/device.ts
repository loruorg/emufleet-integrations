/** EmuFleet runs its own adb server, so that another tool's server cannot disturb its devices. */
export const ADB_SERVER_PORT = 5137;

export type DeviceStatus = "stopped" | "booting" | "running" | "stopping" | "notResponding" | "error" | (string & {});

export interface Device {
  id: string;
  display_name: string;
  api_level: number;
  abi: string;
  tag: string;
  status: DeviceStatus;
  /** The emulator console port. 0 while the device is off. */
  port: number;
  error_message: string | null;
}

/** The adb serial, for example `emulator-5554`. */
export function serial(device: Device): string {
  return `emulator-${device.port}`;
}

/** True while the device has an emulator process. */
export function isActive(device: Device): boolean {
  return device.status !== "stopped" && device.status !== "error";
}
