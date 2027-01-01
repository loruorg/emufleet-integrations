import assert from "node:assert/strict";
import { test } from "node:test";
import { EmuFleet } from "@emufleet/client";
import { fakeApp, fakeEmuFleet, fakePhone, type FakeEmuFleet } from "../../client/test/fake.ts";
import type { Request } from "../src/capabilities.ts";
import { prepare, type End } from "../src/phone.ts";

const request = (over: Partial<Request>): Request => ({ app: "Notes", phone: null, country: null, route: null, values: {}, keepRunning: false, ...over });

/** Prepares a session, and gives what ends it. */
async function begin(app: FakeEmuFleet, over: Partial<Request>): Promise<{ phoneId: string; end: () => Promise<void> }> {
  const ends: End[] = [];
  const { phoneId } = await prepare(await EmuFleet.connect(app), request(over), ends);
  return {
    phoneId,
    end: async () => {
      for (const end of ends.reverse()) await end();
    },
  };
}

test("a model makes a new phone with the app, and the end of the session removes it", async () => {
  await using app = await fakeEmuFleet();
  const session = await begin(app, { phone: "samsung-galaxy-s24", country: "FR" });
  const made = app.phones.find(({ id }) => id === session.phoneId);
  assert.deepEqual([made?.model_id, made?.name, made?.country], ["samsung-galaxy-s24", "Appium session", "FR"]);
  assert.equal(app.apps.filter(({ phoneId }) => phoneId === session.phoneId).length, 1);
  await session.end();
  assert.deepEqual(app.phones.map(({ id }) => id), ["p1"]);
  assert.deepEqual(app.apps.map(({ id }) => id), ["a1"]);
});

test("a new phone goes through a route and takes its country, except when the session names one", async () => {
  await using app = await fakeEmuFleet();
  await begin(app, { phone: "google-pixel-8", route: "berlin" });
  await begin(app, { phone: "google-pixel-8", route: "Office", country: "US" });
  const routed = app.calls.filter(({ tool }) => tool === "update_phone").map(({ args }) => [args["route_id"], args["follows_route"]]);
  assert.deepEqual(routed, [["r1", true], ["r2", false]]);
  await assert.rejects(begin(app, { phone: "google-pixel-8", route: "Oslo" }), /no proxy or VPN with the name Oslo. It has: Berlin, Office/);
});

test("a phone of the user gets its values back", async () => {
  const phone = fakePhone({ changed: ["battery.percent"] });
  await using app = await fakeEmuFleet({ phones: [phone] });
  const before = structuredClone(phone.device);
  const session = await begin(app, { phone: "test", app: "/tmp/notes.apk", values: { battery: { percent: 5 }, network: { kind: "none" } } });
  assert.deepEqual([session.phoneId, phone.device["network"]], ["p1", { kind: "none" }]);
  await session.end();
  assert.deepEqual(phone.device, before);
  assert.deepEqual(phone.changed, ["battery.percent"]);
  assert.equal(app.phones.length, 1);
});

test("an app that is on another phone is put on this one", async () => {
  await using app = await fakeEmuFleet({ phones: [fakePhone(), fakePhone({ id: "p2", name: "Second" })] });
  assert.equal((await begin(app, { phone: "Second" })).phoneId, "p2");
  assert.equal(app.apps.length, 2);
  await assert.rejects(begin(app, {}), /Notes is on 2 phones. Choose one with emufleet:phone/);
});

test("a wrong name is refused with the right ones", async () => {
  await using app = await fakeEmuFleet({ phones: [fakePhone(), fakePhone({ id: "p2", name: "Twin" }), fakePhone({ id: "p3", name: "Twin" })], apps: [fakeApp()] });
  await assert.rejects(begin(app, { phone: "Pixel 8" }), /no phone with the name Pixel 8. Its phones: Test, Twin, Twin. For a new phone, use its model: google-pixel-8, google-pixel-8-pro/);
  await assert.rejects(begin(app, { phone: "Nokia" }), /emufleet call list_phone_models/);
  await assert.rejects(begin(app, { phone: "Twin" }), /2 phones have the name Twin/);
  await assert.rejects(begin(app, { phone: "Test", country: "DE" }), /emufleet:country is for a new phone/);
  await assert.rejects(begin(app, { app: "Mail" }), /no app with the name Mail/);
  assert.equal(app.phones.length, 3);
});

test("a session that fails in the middle leaves no phone behind", async () => {
  await using app = await fakeEmuFleet();
  const ends: End[] = [];
  await assert.rejects(prepare(await EmuFleet.connect(app), request({ app: "Mail", phone: "google-pixel-8" }), ends), /no app with the name Mail/);
  for (const end of ends.reverse()) await end();
  assert.deepEqual(app.phones.map(({ id }) => id), ["p1"]);
});
