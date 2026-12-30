import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDevice } from "../../client/test/fake.ts";
import { takeRequest, useDevice, type W3CCapabilities } from "../src/capabilities.ts";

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
