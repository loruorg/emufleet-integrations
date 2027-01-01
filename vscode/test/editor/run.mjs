/**
 * Runs suite.cjs in a real VS Code with the packaged extension, on Linux with xdotool. EmuFleet must run on this computer
 * with its API on. `EMUFLEET_TEST_APP` is the APK of PriceGrab from F-Droid. `SHOTS` is a folder for pictures of the
 * screen (1440 x 900, with scrot and a window manager).
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

/** Something to see in the pictures. */
const MAIN = `package com.mablanco.pricegrab.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue

@Composable
fun Offer(name: String, onChange: (Double?) -> Unit) {
    var price by rememberSaveable { mutableStateOf("") }
    Column {
        Text(name)
        OutlinedTextField(
            value = price,
            onValueChange = {
                price = it
                onChange(it.toDoubleOrNull())
            },
            label = { Text("Price") },
        )
    }
}
`;

const root = fileURLToPath(new URL("../..", import.meta.url));
const [vsix] = (await readdir(`${root}build`)).filter((file) => file.endsWith(".vsix"));
const folder = await mkdtemp(join(tmpdir(), "emufleet-vscode-"));
execFileSync("unzip", ["-q", `${root}build/${vsix}`, "-d", folder]);
const work = join(folder, "pricegrab");
const output = join(work, "app/build/outputs/apk/debug");
const source = join(work, "app/src/main/java/com/mablanco/pricegrab/ui");
await mkdir(output, { recursive: true });
await mkdir(source, { recursive: true });
await writeFile(join(source, "Offer.kt"), MAIN);
await copyFile(process.env.EMUFLEET_TEST_APP, join(output, "app-debug.apk"));
await mkdir(join(folder, "user/User"), { recursive: true });
await writeFile(
  join(folder, "user/User/settings.json"),
  JSON.stringify({
    "security.workspace.trust.enabled": false,
    "workbench.startupEditor": "none",
    "editor.minimap.enabled": false,
    "chat.commandCenter.enabled": false,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "workbench.colorTheme": process.env.THEME ?? "Default Dark Modern",
    "files.simpleDialog.enable": true,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
  }),
);
try {
  await runTests({
    version: process.env.VSCODE_VERSION ?? "stable",
    extensionDevelopmentPath: `${folder}/extension`,
    extensionTestsPath: `${root}test/editor/suite.cjs`,
    extensionTestsEnv: { WORK: work, SOURCE: join(source, "Offer.kt"), APK: join(output, "app-debug.apk"), SHOTS: process.env.SHOTS },
    launchArgs: [work, `--user-data-dir=${folder}/user`, "--disable-gpu", "--no-sandbox", "--password-store=basic"],
  });
} finally {
  await rm(folder, { recursive: true, force: true });
}
