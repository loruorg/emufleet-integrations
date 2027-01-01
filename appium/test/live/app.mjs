// Real sessions: node test/live/app.mjs <app.apk> "<name of the app>" "<text on its first screen>".
// An Appium server with the plugin and the UiAutomator2 driver must listen on port 4723, and EmuFleet must be open.
// `adb` and `emufleet` have to be on the PATH.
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

const port = process.env.ANDROID_ADB_SERVER_PORT;
const common = { platformName: "Android", "appium:automationName": "UiAutomator2", ...(port && { "appium:adbPort": Number(port) }) };
const start = (extra) => call("POST", "/session", { capabilities: { alwaysMatch: { ...common, ...extra }, firstMatch: [{}] } });
const run = (program, ...args) => execFileSync(program, args, { encoding: "utf8" });
const emufleet = (tool, args = {}) => JSON.parse(run("emufleet", "call", tool, JSON.stringify(args)));
const phones = () => emufleet("list_phones").phones;
const connected = () => run("adb", "devices").match(/127\.0\.0\.1:\d+\s+device/g)?.length ?? 0;

/** Looks for the text in the app, and ends the session after `during`. */
async function use({ sessionId, capabilities }, during = () => {}) {
  assert.deepEqual(Object.keys(capabilities).filter((key) => key.includes("emufleet")), []);
  const element = await call("POST", `/session/${sessionId}/element`, { using: "xpath", value: `//*[contains(@text, "${text}")]` });
  assert.ok(await call("GET", `/session/${sessionId}/element/${Object.values(element)[0]}/text`));
  during();
  await call("DELETE", `/session/${sessionId}`);
}

const before = phones();

await assert.rejects(start({ "emufleet:device": "Pixel" }), /no emulators any more.*Use emufleet:app/);
await assert.rejects(start({ "emufleet:app": "No such app" }), /no app with the name No such app/);
await assert.rejects(start({ "emufleet:app": "No such app", "emufleet:phone": "google-pixel-8" }), /no app with the name/);
await assert.rejects(start({ "emufleet:app": file, "emufleet:battery": { percent: 500 } }), /battery\.percent/);
assert.deepEqual(phones().map(({ id }) => id), before.map(({ id }) => id), "a session that did not start left a phone");

// Two new phones at the same time, one of them with values of its own.
const galaxy = { "emufleet:phone": "samsung-galaxy-s24", "emufleet:country": "DE", "emufleet:battery": { percent: 15 }, "emufleet:place": { latitude: 48.14, longitude: 11.58 } };
const sessions = await Promise.all([start({ "emufleet:app": file, ...galaxy }), start({ "emufleet:app": file, "emufleet:phone": "google-pixel-8" })]);
assert.equal(connected(), 2);
const made = phones().filter(({ name }) => name === "Appium session");
assert.deepEqual(made.map(({ model_id }) => model_id).toSorted(), ["google-pixel-8", "samsung-galaxy-s24"]);
const { device, country } = emufleet("get_phone", { phone_id: made.find(({ model_id }) => model_id.startsWith("samsung")).id });
assert.deepEqual([country, device.battery.percent, device.place.latitude], ["DE", 15, 48.14]);
await Promise.all(sessions.map((session) => use(session)));
assert.deepEqual(phones().map(({ id }) => id), before.map(({ id }) => id));
assert.equal(connected(), 0, "adb is still connected");
console.log("Two new phones at once");

// A phone of the user: it gets the app, and its battery back after the session.
const mine = emufleet("create_phone", { model_id: "xiaomi-14", name: "Mine" });
emufleet("update_phone", { phone_id: mine.id, device: { battery: { percent: 33 } } });
const own = { "emufleet:phone": "Mine", "emufleet:battery": { percent: 5 }, "emufleet:network": { kind: "none" } };
const now = () => emufleet("get_phone", { phone_id: mine.id, groups: ["battery", "network"] });
await use(await start({ "emufleet:app": file, ...own }), () => assert.deepEqual([now().device.battery.percent, now().device.network.kind], [5, "none"]));
assert.deepEqual(now().changed, ["battery.percent"]);
assert.deepEqual([now().device.battery.percent, now().device.network.kind], [33, "wifi"]);
console.log("A phone with its own values again");

// The app by its name, where it is, and left open.
const kept = await start({ "emufleet:app": name, "emufleet:phone": "Mine", "emufleet:keepRunning": true });
await use(kept);
const isOpen = () => phones().find(({ id }) => id === mine.id).apps[0].state === "running";
assert.ok(isOpen(), "keepRunning closed the app");
await use(await start({ "emufleet:app": name, "emufleet:phone": "Mine" }));
assert.ok(isOpen(), "a session closed an app that was open before it");
assert.equal(connected(), 0, "adb is still connected");
emufleet("remove_phone", { phone_id: mine.id });
console.log(`The app by its name, Android ${kept.capabilities.platformVersion}`);
