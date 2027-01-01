import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fakeEmuFleet } from "../../client/test/fake.ts";
import type { W3CCapabilities } from "../src/capabilities.ts";
import { EmuFleetPlugin } from "../src/plugin.ts";

const skip = process.platform === "win32";

/** An adb that connects to everything. */
function useAdb(): void {
  const sdk = mkdtempSync(join(tmpdir(), "emufleet-sdk-"));
  mkdirSync(join(sdk, "platform-tools"));
  const adb = join(sdk, "platform-tools/adb");
  writeFileSync(adb, '#!/bin/sh\necho "connected to $4"\n');
  chmodSync(adb, 0o755);
  process.env["ANDROID_HOME"] = sdk;
}

const plugin = (): EmuFleetPlugin => new EmuFleetPlugin("emufleet", {}, null);
const caps = (): W3CCapabilities => ({ alwaysMatch: { "emufleet:app": "Notes", "emufleet:phone": "google-pixel-8" }, firstMatch: [{}] });
const made = (id: string) => async () => ({ value: [id, {}, "W3C"] });

test("the end of one session leaves the phone of another one alone", { skip }, async () => {
  await using app = await fakeEmuFleet();
  process.env["EMUFLEET_DATA_DIR"] = app.dataDir;
  useAdb();
  // As Appium 3 does: one object for both, and a new one for the end of the second.
  const shared = plugin();
  await Promise.all([shared.createSession(made("one"), null, null, null, caps()), shared.createSession(made("two"), null, null, null, caps())]);
  assert.equal(app.phones.length, 3);
  await shared.deleteSession(async () => null, null, "one");
  assert.equal(app.phones.length, 2);
  assert.equal(app.apps.filter(({ state }) => state === "running").length, 1, "the app of the other session is closed");
  await plugin().onUnexpectedShutdown({ sessionId: "two" });
  assert.deepEqual(app.phones.map(({ id }) => id), ["p1"]);
});

test("a session that the driver refuses leaves nothing behind", { skip }, async () => {
  await using app = await fakeEmuFleet();
  process.env["EMUFLEET_DATA_DIR"] = app.dataDir;
  useAdb();
  await plugin().createSession(async () => ({ error: new Error("no") }), null, null, null, caps());
  assert.deepEqual(app.phones.map(({ id }) => id), ["p1"]);
});

test("keepRunning leaves the phone and the app", { skip }, async () => {
  await using app = await fakeEmuFleet();
  process.env["EMUFLEET_DATA_DIR"] = app.dataDir;
  useAdb();
  const keep = caps();
  Object.assign(keep.alwaysMatch ?? {}, { "emufleet:keepRunning": true });
  await plugin().createSession(made("three"), null, null, null, keep);
  await plugin().deleteSession(async () => null, null, "three");
  assert.equal(app.phones.length, 2);
  assert.equal(app.apps.at(-1)?.state, "running");
});
