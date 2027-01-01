import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import * as vscode from "vscode";

const DOWNLOAD = vscode.Uri.parse("https://emufleet.com/download");

function command(): [string, string[]] | null {
  if (process.platform === "darwin") return ["open", ["-b", "com.emufleet.desktop"]];
  const { LOCALAPPDATA = "", ProgramFiles = "", PATH = "" } = process.env;
  const places =
    process.platform === "win32"
      ? [join(LOCALAPPDATA, "EmuFleet", "emufleet.exe"), join(ProgramFiles, "EmuFleet", "emufleet.exe")]
      : PATH.split(delimiter).map((folder) => join(folder, "emufleet"));
  const program = places.find((place) => existsSync(place));
  return program ? [program, []] : null;
}

export async function download(): Promise<void> {
  await vscode.env.openExternal(DOWNLOAD);
}

/** Starts EmuFleet, or offers the download when it is not in a known place. */
export async function openProgram(): Promise<void> {
  const found = command();
  const opened =
    found !== null &&
    (await new Promise<boolean>((done) => {
      const child = spawn(found[0], found[1], { detached: true, stdio: "ignore" });
      child.once("error", () => done(false));
      // `open` ends at once and says whether macOS knows the app. The app itself keeps running.
      if (process.platform === "darwin") child.once("exit", (code) => done(code === 0));
      else child.once("spawn", () => done(true));
      child.unref();
    }));
  if (opened) return;
  const choice = await vscode.window.showWarningMessage("EmuFleet was not found on this computer. If it is a portable copy, open it yourself.", "Download");
  if (choice) await download();
}
