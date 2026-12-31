/** An Android app that runs as a program of this computer, without an emulator. */
export interface ComputerApp {
  id: string;
  name: string;
  package: string;
  state: "stopped" | "starting" | "running" | "closing" | (string & {});
  /** Where adb finds the app while it is open. Null when adb may not connect. */
  adbAddress: string | null;
  /** The app is open, and a changed option waits for its next start. */
  needsRestart: boolean;
}

/** The files that EmuFleet takes as one app. */
const FILE = /\.(apk|apks|xapk|apkm)$/i;

export function isAppFile(text: string): boolean {
  return FILE.test(text);
}
