import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDevice } from "../../client/test/fake.ts";
import { adbPort, takeRequest, useApp, useDevice, type W3CCapabilities } from "../src/capabilities.ts";

test("a session without emufleet capabilities is left alone", () => {
  const caps: W3CCapabilities = { alwaysMatch: { "appium:udid": "R58" }, firstMatch: [{}] };
  assert.equal(takeRequest(caps), null);
  assert.deepEqual(caps, { alwaysMatch: { "appium:udid": "R58" }, firstMatch: [{}] });
});

test("the driver gets the device and none of our capabilities", () => {
  const caps: W3CCapabilities = {
    alwaysMatch: { platformName: "Android", "emufleet:device": "Pixel 8", "appium:avd": "old" },
    firstMatch: [{ "emufleet:headless": true, "appium:udid": "other" }],
  };
  const request = takeRequest(caps);
  assert.deepEqual(request, { device: "Pixel 8", headless: true, checkpoint: null, bootTimeout: 300, keepRunning: false });
  useDevice(caps, fakeDevice({ status: "running", port: 5558 }));
  assert.deepEqual(caps, {
    alwaysMatch: { platformName: "Android", "appium:udid": "emulator-5558", "appium:adbPort": 5137 },
    firstMatch: [{}],
  });
});

test("a wrong capability is refused with the right one", () => {
  const take = (caps: Record<string, unknown>): unknown => takeRequest({ alwaysMatch: caps });
  assert.throws(() => take({ "emufleet:headless": true }), /emufleet:device must be the name or the id/);
  assert.throws(() => take({ "emufleet:device": "a", "emufleet:snapshot": "x" }), /There is no capability emufleet:snapshot. Use .*emufleet:checkpoint/);
  assert.throws(() => take({ "emufleet:device": "a", "emufleet:keepRunning": "yes" }), /must be true or false/);
});

test("a session with an app gets the address of the app", () => {
  const caps: W3CCapabilities = {
    alwaysMatch: { platformName: "Android", "emufleet:app": "Notes", "appium:avd": "old" },
    firstMatch: [{ "appium:udid": "other", "appium:adbPort": 5040 }],
  };
  assert.deepEqual(takeRequest(caps), { app: "Notes", keepRunning: false });
  assert.equal(adbPort(caps), 5040);
  useApp(caps, "127.0.0.1:47500");
  assert.deepEqual(caps, {
    alwaysMatch: { platformName: "Android", "appium:udid": "127.0.0.1:47500" },
    firstMatch: [{ "appium:adbPort": 5040 }],
  });
});

test("an app and the capabilities of an emulator do not go together", () => {
  const take = (caps: Record<string, unknown>): unknown => takeRequest({ alwaysMatch: caps });
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:device": "Pixel 8" }), /not both/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:speed": 2 }), /There is no capability emufleet:speed. Use emufleet:app/);
  assert.throws(() => take({ "emufleet:app": "" }), /the name of an app in EmuFleet or the path of an APK/);
});
