import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dataDir, EmuFleet, serial } from "../src/index.ts";
import { fakeApp, fakeDevice, fakeEmuFleet } from "./fake.ts";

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
  const device = await (await EmuFleet.connect(app)).loadCheckpoint("d1", "clean");
  assert.equal(serial(device), "emulator-5554");
  assert.deepEqual(app.calls.map((c) => c.tool), ["get_device", "load_snapshot", "shell", "shell", "get_device"]);
});

test("an emulator that ends during a load is restarted, as it was started", async () => {
  await using app = await fakeEmuFleet({ devices: [fakeDevice({ status: "running", port: 5554 })], loads: ["crash", "crash"] });
  const device = await (await EmuFleet.connect(app)).loadCheckpoint("d1", "clean", { headless: true });
  assert.equal(device.status, "running");
  const tools = app.calls.map((c) => c.tool);
  assert.equal(tools.filter((tool) => tool === "load_snapshot").length, 3);
  assert.ok(tools.indexOf("stop_device") < tools.indexOf("start_device"));
  assert.deepEqual(app.calls.find((c) => c.tool === "start_device")?.args, { device_id: "d1", headless: true });
});

test("an unknown checkpoint is an error at once", async () => {
  await using app = await fakeEmuFleet({ devices: [fakeDevice({ status: "running", port: 5554 })] });
  await assert.rejects((await EmuFleet.connect(app)).loadCheckpoint("d1", "unknown"), { kind: "not_found" });
  assert.equal(app.calls.some((c) => c.tool === "stop_device"), false);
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

test("an app opens with an address for adb", async () => {
  await using app = await fakeEmuFleet();
  const opened = await (await EmuFleet.connect(app)).openForAdb("Notes");
  assert.deepEqual([opened.address, opened.wasOpen, opened.app.state], ["127.0.0.1:47500", false, "running"]);
  assert.deepEqual(app.calls.map((c) => c.tool), ["update_computer_app", "open_computer_app"]);
  assert.deepEqual(app.calls[0]?.args, { app_id: "Notes", adb: true });
});

test("an app that was open without adb starts again, and the file of an app is added first", async () => {
  await using app = await fakeEmuFleet({ apps: [fakeApp({ state: "running" })] });
  const opened = await (await EmuFleet.connect(app)).openForAdb("/tmp/notes.apk");
  assert.equal(opened.wasOpen, true);
  assert.deepEqual(app.calls.map((c) => c.tool), ["add_computer_app", "update_computer_app", "close_computer_app", "open_computer_app"]);
});

test("an app that is ready for adb stays open", async () => {
  await using app = await fakeEmuFleet({ apps: [fakeApp({ state: "running", adbAddress: "127.0.0.1:47502" })] });
  const opened = await (await EmuFleet.connect(app)).openForAdb("a1");
  assert.equal(opened.address, "127.0.0.1:47502");
  assert.equal(app.calls.some((c) => c.tool === "close_computer_app"), false);
});
