import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dataDir, EmuFleet, undo } from "../src/index.ts";
import { fakeApp, fakeEmuFleet } from "./fake.ts";

test("the data folder is the one that the app uses on each system", () => {
  const at = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}): string => dataDir({ platform, env, home: "/home/u" });
  assert.equal(at("darwin"), "/home/u/Library/Application Support/emufleet");
  assert.equal(at("linux"), "/home/u/.local/share/emufleet");
  assert.equal(at("linux", { XDG_DATA_HOME: "/data" }), "/data/emufleet");
  assert.equal(at("win32", { LOCALAPPDATA: "/local" }), "/local/com.emufleet.desktop");
  assert.equal(at("darwin", { EMUFLEET_DATA_DIR: "/custom" }), "/custom");
});

test("an error of the API keeps its kind and message", async () => {
  await using app = await fakeEmuFleet();
  const fleet = await EmuFleet.connect(app);
  await assert.rejects(fleet.phoneValues("Nexus", ["battery"]), { kind: "not_found", message: /No phone has the id or name "Nexus"/ });
});

test("a tool that an older EmuFleet does not have asks for an update", async () => {
  await using app = await fakeEmuFleet();
  await assert.rejects((await EmuFleet.connect(app)).tool("list_tablets"), { kind: "old", message: /needs EmuFleet 0\.4\.0 or later/ });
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
  assert.deepEqual(app.tools(), ["update_computer_app", "open_computer_app"]);
  assert.deepEqual(app.calls[0]?.args, { app_id: "Notes", adb: true });
});

test("an app that was open without adb starts again", async () => {
  await using app = await fakeEmuFleet({ apps: [fakeApp({ state: "running" })] });
  const opened = await (await EmuFleet.connect(app)).openForAdb("a1");
  assert.equal(opened.wasOpen, true);
  assert.deepEqual(app.tools(), ["update_computer_app", "close_computer_app", "open_computer_app"]);
});

test("an app that is ready for adb stays open", async () => {
  await using app = await fakeEmuFleet({ apps: [fakeApp({ state: "running", adbAddress: "127.0.0.1:47502" })] });
  const opened = await (await EmuFleet.connect(app)).openForAdb("a1");
  assert.equal(opened.address, "127.0.0.1:47502");
  assert.equal(app.tools().includes("close_computer_app"), false);
});

test("a phone gets its own values back, and then those that a person had changed", () => {
  const device = { battery: { percent: 7, status: "charging" }, network: { kind: "wifi", wifi: { ssid: "Cafe", rssi_dbm: -50 } }, files: [{ path: "/a" }] };
  const before = { device, changed: ["battery.percent", "network.wifi.ssid", "files", "place.latitude"] };
  assert.deepEqual(undo(before, ["battery"]), [{ battery: null }, { battery: { percent: 7 } }]);
  assert.deepEqual(undo(before, ["network", "files"]), [
    { network: null, files: null },
    { network: { wifi: { ssid: "Cafe" } }, files: [{ path: "/a" }] },
  ]);
  assert.deepEqual(undo({ device, changed: [] }, ["battery"]), [{ battery: null }]);
});
