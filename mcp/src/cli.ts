#!/usr/bin/env node
import { createInterface } from "node:readline";
import { answer, type Message } from "./bridge.ts";

const HELP = `emufleet-mcp connects an MCP client to the EmuFleet app on this computer.

Add it to your AI client as a stdio server: npx -y emufleet-mcp
Get EmuFleet: https://emufleet.com/download
Setup and tools: https://emufleet.com/integrations/mcp
`;

if (process.argv.length > 2 || process.stdin.isTTY) {
  process.stdout.write(HELP);
  process.exit(0);
}

const write = (reply: unknown): void => {
  process.stdout.write(`${JSON.stringify(reply)}\n`);
};

async function handle(line: string): Promise<void> {
  let message: Message;
  try {
    message = JSON.parse(line) as Message;
  } catch {
    write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "The message is not valid JSON." } });
    return;
  }
  try {
    const reply = await answer(message);
    if (reply !== null) write(reply);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    write({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32603, message: text } });
  }
}

// Not awaited: a long tool call must not hold up the messages after it.
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim()) void handle(line);
}
