// Writes src/standby.json from the running EmuFleet app: what `initialize` and `tools/list` answer.
// Run it after a release of the app that changes the tools: `npm run tools -w emufleet-mcp`.
import { writeFileSync } from "node:fs";
import { EmuFleet } from "@emufleet/client";

const fleet = await EmuFleet.connect();

async function ask(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const response = await fleet.post("/mcp", body);
  return ((await response.json()) as { result: Record<string, unknown> }).result;
}

const start = await ask("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "emufleet-mcp", version: "1" },
});
const { tools } = await ask("tools/list", {});
const standby = { serverInfo: start["serverInfo"], instructions: start["instructions"], tools };
writeFileSync(new URL("../src/standby.json", import.meta.url), `${JSON.stringify(standby, null, 1)}\n`);
