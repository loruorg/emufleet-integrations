// A real session: node test/live/session.mjs "<device>" [checkpoint]. An Appium server with the plugin and the
// UiAutomator2 driver must listen on port 4723, and the EmuFleet app must be open.
import assert from "node:assert/strict";

const [device, checkpoint] = process.argv.slice(2);

async function call(method, path, body) {
  const response = await fetch(`http://127.0.0.1:4723${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  const { value } = await response.json();
  if (value?.error) throw new Error(value.message);
  return value;
}

const start = (extra) =>
  call("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        "appium:appPackage": "com.android.settings",
        "appium:appActivity": ".Settings",
        "appium:adbExecTimeout": 120_000,
        "appium:uiautomator2ServerInstallTimeout": 120_000,
        "appium:uiautomator2ServerLaunchTimeout": 120_000,
        ...extra,
      },
      firstMatch: [{}],
    },
  });

await assert.rejects(start({ "emufleet:device": "No such device" }), /No device has the id or name/);
await assert.rejects(start({ "emufleet:device": device, "emufleet:snapshot": "x" }), /There is no capability/);

const { sessionId, capabilities } = await start({
  "emufleet:device": device,
  "emufleet:headless": true,
  ...(checkpoint && { "emufleet:checkpoint": checkpoint }),
});
assert.deepEqual(Object.keys(capabilities).filter((name) => name.includes("emufleet")), []);
const element = await call("POST", `/session/${sessionId}/element`, { using: "xpath", value: "//android.widget.TextView[1]" });
const text = await call("GET", `/session/${sessionId}/element/${Object.values(element)[0]}/text`);
assert.ok(text, "the first text of Settings is empty");
await call("DELETE", `/session/${sessionId}`);
console.log(`Session on ${device}, Android ${capabilities.platformVersion}: read "${text}"`);
