import assert from "node:assert/strict";
import { test } from "node:test";
import { adbPort, takeRequest, useApp, type W3CCapabilities } from "../src/capabilities.ts";

const take = (caps: Record<string, unknown>): unknown => takeRequest({ alwaysMatch: caps });

test("a session without emufleet capabilities is left alone", () => {
  const caps: W3CCapabilities = { alwaysMatch: { "appium:udid": "R58" }, firstMatch: [{}] };
  assert.equal(takeRequest(caps), null);
  assert.deepEqual(caps, { alwaysMatch: { "appium:udid": "R58" }, firstMatch: [{}] });
});

test("the driver gets the address of the app and none of our capabilities", () => {
  const caps: W3CCapabilities = {
    alwaysMatch: { platformName: "Android", "emufleet:app": "Notes", "appium:avd": "old", "emufleet:battery": { percent: 5 } },
    firstMatch: [{ "emufleet:phone": "google-pixel-8", "emufleet:country": "DE", "appium:udid": "other", "appium:adbPort": 5040 }],
  };
  assert.deepEqual(takeRequest(caps), {
    app: "Notes",
    phone: "google-pixel-8",
    country: "DE",
    route: null,
    values: { battery: { percent: 5 } },
    keepRunning: false,
  });
  assert.equal(adbPort(caps), 5040);
  assert.equal(adbPort({}), 5037);
  useApp(caps, "127.0.0.1:47500");
  assert.deepEqual(caps, {
    alwaysMatch: { platformName: "Android", "appium:udid": "127.0.0.1:47500" },
    firstMatch: [{ "appium:adbPort": 5040 }],
  });
});

test("a capability of emulators names what to use now", () => {
  assert.throws(() => take({ "emufleet:headless": true, "emufleet:device": "Pixel 8" }), /no emulators any more, so there is no emufleet:device. Use emufleet:app .* and emufleet:phone/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:checkpoint": "clean" }), /Use emufleet:phone with a model/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:bootTimeout": 60 }), /Take the capability out/);
});

test("a wrong capability is refused with the right one", () => {
  assert.throws(() => take({ "emufleet:phone": "Test" }), /emufleet:app must be the name of an app in EmuFleet or the path of an APK/);
  assert.throws(() => take({ "emufleet:app": "" }), /emufleet:app must be the name of an app/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:speed": 2 }), /There is no capability emufleet:speed. Use emufleet:app, emufleet:phone/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:battery": 15 }), /emufleet:battery must be an object, such as {"percent": 15}/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:route": "Berlin" }), /emufleet:route is for a new phone/);
  assert.throws(() => take({ "emufleet:app": "Notes", "emufleet:keepRunning": "yes" }), /must be true or false/);
});
