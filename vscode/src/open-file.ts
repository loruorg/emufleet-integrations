import { basename } from "node:path";
import * as vscode from "vscode";
import type { Fleet } from "./fleet.ts";
import { pickPhone } from "./pick.ts";

const KINDS = ["apk", "apks", "xapk", "apkm"];
const DIALOG = { title: "Choose an app", openLabel: "Open", filters: { "Android apps": KINDS } };

/** The apps in the workspace, the newest first. Gradle keeps half-finished ones in `intermediates`. */
async function builds(): Promise<vscode.Uri[]> {
  const files = await vscode.workspace.findFiles(`**/*.{${KINDS.join(",")}}`, "**/{node_modules,intermediates}/**");
  const dated = await Promise.all(files.map(async (file) => ({ file, at: (await vscode.workspace.fs.stat(file)).mtime })));
  return dated.toSorted((one, other) => other.at - one.at).map(({ file }) => file);
}

async function chooseFile(): Promise<vscode.Uri | undefined> {
  const found = await builds();
  if (found.length > 0) {
    const items = found.map((file) => ({ label: basename(file.fsPath), description: vscode.workspace.asRelativePath(file), file }));
    const other = { label: "Choose another file", description: "", file: undefined };
    const chosen = await vscode.window.showQuickPick([...items, other], { placeHolder: "App to open, the newest first" });
    if (!chosen || chosen.file) return chosen?.file;
  }
  return (await vscode.window.showOpenDialog(DIALOG))?.[0];
}

/** Puts an app of the workspace on a phone and opens it. `given` is a file of the explorer or a phone of the list. */
export async function openFile(fleet: Fleet, given: unknown): Promise<void> {
  const file = given instanceof vscode.Uri ? given : await chooseFile();
  const phone = file && (await pickPhone(fleet, given));
  if (!file || !phone) return;
  const title = `Opening ${basename(file.fsPath)} on ${phone.name}`;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, async () => {
    const app = await fleet.connect();
    const added = await app.addApp(file.fsPath, phone.id);
    // A new build of an app that is open waits for its next start.
    if (added.needsRestart) await app.closeApp(added.id);
    await app.openApp(added.id);
  });
}
