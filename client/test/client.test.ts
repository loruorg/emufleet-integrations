import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dataDir, EmuFleet, serial } from "../src/index.ts";
import { fakeDevice, fakeEmuFleet } from "./fake.ts";

test("the data folder is the one that the app uses on each system", () => {
  const at = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}): string => dataDir({ platform, env, home: "/home/u" });
  assert.equal(at("darwin"), "/home/u/Library/Application Support/emufleet");
  assert.equal(at("linux"), "/home/u/.local/share/emufleet");
  assert.equal(at("linux", { XDG_DATA_HOME: "/data" }), "/data/emufleet");
  assert.equal(at("win32", { LOCALAPPDATA: "/local" }), "/local/com.emufleet.desktop");
  assert.equal(at("darwin", { EMUFLEET_DATA_DIR: "/custom" }), "/custom");
});

test("boot starts a stopped device and waits until it runs", async () => {
  await using app = await fakeEmuFleet();
  const fleet = await EmuFleet.connect(app);
  const device = await fleet.boot("Pixel 8", { headless: true });
  assert.equal(device.status, "running");
  assert.equal(serial(device), "emulator-5554");
  assert.deepEqual(app.calls.find((c) => c.tool === "start_device")?.args, { device_id: "d1", headless: true });
});

test("boot does not start a device that runs", async () => {
  await using app = await fakeEmuFleet({ devices: [fakeDevice({ status: "running", port: 5556 })] });
  const device = await (await EmuFleet.connect(app)).boot("d1");
  assert.equal(serial(device), "emulator-5556");
  assert.deepEqual(app.calls.map((c) => c.tool), ["get_device"]);
});

test("a checkpoint is loaded when the device answers again", async () => {
  await using app = await fakeEmuFleet({ devices: [fakeDevice({ status: "running", port: 5554 })] });
  await (await EmuFleet.connect(app)).loadCheckpoint("d1", "clean");
  assert.deepEqual(app.calls.map((c) => c.tool), ["load_snapshot", "shell", "shell"]);
});

test("an error of the API keeps its kind and message", async () => {
  await using app = await fakeEmuFleet();
  const fleet = await EmuFleet.connect(app);
  await assert.rejects(fleet.device("Nexus"), { kind: "not_found", message: "No device has that id or name." });
});

test("a program that does not hold the token never gets it", async () => {
  await using app = await fakeEmuFleet({ proof: "00".repeat(32) });
  await assert.rejects(EmuFleet.connect(app), { kind: "untrusted" });
  assert.deepEqual(app.calls, []);
});

test("the error says what to do when the app is off or not installed", async () => {
  const empty = mkdtempSync(join(tmpdir(), "emufleet-empty-"));
  await assert.rejects(EmuFleet.connect({ dataDir: empty }), { kind: "not_set_up", message: /emufleet\.com\/download/ });
  writeFileSync(join(empty, "api-token"), "t");
  writeFileSync(join(empty, "config.json"), JSON.stringify({ api: { port: 9 } }));
  await assert.rejects(EmuFleet.connect({ dataDir: empty }), { kind: "off", message: /Open EmuFleet/ });
});
