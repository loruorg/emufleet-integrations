/** An Android app in EmuFleet. The same app on two phones is two entries, each with data of its own. */
export interface App {
  id: string;
  /** The phone that it is on. */
  phoneId: string;
  name: string;
  package: string;
  version: string;
  state: "stopped" | "starting" | "running" | "closing" | (string & {});
  /** Where adb finds the app while it is open. Null when adb may not connect. */
  adbAddress: string | null;
  /** The app is open, and a changed option or a value of its phone waits for the next start. */
  needsRestart: boolean;
}

/** The files that EmuFleet takes as one app. */
const FILE = /\.(apk|apks|xapk|apkm)$/i;

export function isAppFile(text: string): boolean {
  return FILE.test(text);
}

/** `key` is the id or the package of the app, or its name in any case. */
export function isNamed(app: Pick<App, "id" | "name" | "package">, key: string): boolean {
  return app.id === key || app.package === key || app.name.toLowerCase() === key.toLowerCase();
}
