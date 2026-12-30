const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const vscode = require("vscode");

const { SHOTS, EMUFLEET_TEST_DEVICE: name } = process.env;
const run = (command, ...args) => vscode.commands.executeCommand(command, ...args);

async function until(what, check, seconds = 200) {
  console.log(`Waiting for ${what}`);
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = await check();
    if (value) return value;
    assert.ok(Date.now() < end, `not in ${seconds} s: ${what}`);
    await sleep(500);
  }
}

async function shot(file) {
  if (!SHOTS) return;
  await sleep(3000);
  execFileSync("import", ["-window", "root", join(SHOTS, `${file}.png`)]);
}

/** A call to the app without the extension, to see what the extension did. */
async function tool(tool, args = {}) {
  const data = process.env.EMUFLEET_DATA_DIR ?? join(process.env.HOME, ".local/share/emufleet");
  const { api } = JSON.parse(readFileSync(join(data, "config.json"), "utf8"));
  const response = await fetch(`http://127.0.0.1:${api.port}/v1/tools/${tool}`, {
    method: "POST",
    headers: { authorization: `Bearer ${readFileSync(join(data, "api-token"), "utf8").trim()}` },
    body: JSON.stringify(args),
  });
  return response.json();
}
const device = () => tool("get_device", { device_id: name });
const tabs = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));

exports.run = async () => {
  const extension = vscode.extensions.getExtension("emufleet.emufleet");
  await extension.activate();
  await run("emufleet.devices.focus");
  await run("vscode.open", vscode.Uri.file(join(process.env.WORK, "lib/main.dart")));
  await run("emufleet.devices.focus");
  await shot("list");

  // Start: the device boots and its live screen opens.
  if ((await device()).status !== "stopped") await tool("stop_device", { device_id: name });
  await until("the device is off", async () => (await device()).status === "stopped");
  const starting = run("emufleet.start", await device());
  await until("a boot", async () => (await device()).status === "booting", 30);
  await shot("booting");
  await starting;
  assert.equal((await device()).status, "running");
  await until("the screen tab", () => tabs().includes(name), 10);
  await tool("launch_app", { device_id: name, package: "com.android.settings" });
  // A new device draws its first app slowly.
  if (SHOTS) await sleep(20_000);
  await shot("screen");

  await run("emufleet.showLog", await device());
  await shot("log");

  // The terminal setting: adb in a new terminal finds the device.
  await vscode.workspace.getConfiguration().update("emufleet.terminal.useDevices", true, vscode.ConfigurationTarget.Global);
  const terminal = vscode.window.createTerminal("adb");
  terminal.show();
  const found = vscode.Uri.file(join(process.env.WORK, "adb.txt"));
  await sleep(2000);
  terminal.sendText(`adb devices > "${found.fsPath}"; adb devices`);
  const text = await until(
    "adb devices",
    async () => {
      const bytes = await vscode.workspace.fs.readFile(found).then((b) => b, () => null);
      return bytes && Buffer.from(bytes).toString().includes("emulator-") ? Buffer.from(bytes).toString() : null;
    },
    30,
  );
  assert.match(text, /emulator-\d+\tdevice/);
  await shot("terminal");

  await run("emufleet.stop", await device());
  await until("the device is off", async () => (await device()).status === "stopped");
};
