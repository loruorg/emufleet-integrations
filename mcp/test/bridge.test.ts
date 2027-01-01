import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fakeEmuFleet } from "../../client/test/fake.ts";
import { answer, type Message } from "../src/bridge.ts";

const call = (method: string, params: Record<string, unknown> = {}): Message => ({ jsonrpc: "2.0", id: 1, method, params });
const noApp = { dataDir: mkdtempSync(join(tmpdir(), "emufleet-none-")) };

test("a message goes to the app, and its answer comes back", async () => {
  await using app = await fakeEmuFleet();
  assert.deepEqual(await answer(call("tools/list"), app), { jsonrpc: "2.0", id: 1, result: { method: "tools/list" } });
});

test("without the app, the client still gets the handshake and all tools", async () => {
  const start = (await answer(call("initialize", { protocolVersion: "2025-03-26" }), noApp)) as { result: Record<string, unknown> };
  assert.equal(start.result["protocolVersion"], "2025-03-26");
  const list = (await answer(call("tools/list"), noApp)) as { result: { tools: { name: string }[] } };
  assert.ok(list.result.tools.some((tool) => tool.name === "open_computer_app"));
  assert.equal(await answer({ jsonrpc: "2.0", method: "notifications/initialized" }, noApp), null);
});

test("without the app, a tool call says what to do", async () => {
  const reply = (await answer(call("tools/call", { name: "list_phones" }), noApp)) as {
    result: { isError: boolean; content: { text: string }[] };
  };
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0]?.text ?? "", /https:\/\/emufleet\.com\/download/);
});
