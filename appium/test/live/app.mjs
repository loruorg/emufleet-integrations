// A real session with an app on this computer: node test/live/app.mjs <app.apk> "<name of the app>" "<text on its first screen>".
// An Appium server with the plugin and the UiAutomator2 driver must listen on port 4723, and the EmuFleet app must be open.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [file, name, text] = process.argv.slice(2);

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
    capabilities: { alwaysMatch: { platformName: "Android", "appium:automationName": "UiAutomator2", ...extra }, firstMatch: [{}] },
  });
const devices = () => execFileSync(process.env.ADB ?? "adb", ["devices"], { encoding: "utf8" });

await assert.rejects(start({ "emufleet:app": "No such app" }), /No app|not found|has the id/i);
await assert.rejects(start({ "emufleet:app": name, "emufleet:device": "Pixel" }), /not both/);

// First the file, which adds the app, and then its name.
for (const app of [file, name]) {
  const { sessionId, capabilities } = await start({ "emufleet:app": app });
  assert.deepEqual(Object.keys(capabilities).filter((key) => key.includes("emufleet")), []);
  const element = await call("POST", `/session/${sessionId}/element`, { using: "xpath", value: `//*[contains(@text, "${text}")]` });
  assert.ok(await call("GET", `/session/${sessionId}/element/${Object.values(element)[0]}/text`));
  assert.match(devices(), /127\.0\.0\.1:\d+\s+device/);
  await call("DELETE", `/session/${sessionId}`);
  assert.doesNotMatch(devices(), /127\.0\.0\.1:\d+\s+device/, "adb is still connected");
  console.log(`Session with ${app}, Android ${capabilities.platformVersion}: found "${text}"`);
}
