import { EmuFleet, EmuFleetError, type Connection } from "@emufleet/client";
import standby from "./standby.json" with { type: "json" };

export interface Message {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** The protocol versions that the app supports, newest first. */
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

/**
 * Passes one message of an MCP client to the app and returns its answer, or null for a notification.
 * The app keeps no session, so each message stands alone. While the app is off or not installed, the
 * handshake and the tool list are answered here, so that the client keeps the server. A tool call then
 * gets the reason, and works as soon as the app runs.
 */
export async function answer(message: Message, connection: Connection = {}): Promise<unknown> {
  try {
    const fleet = await EmuFleet.connect(connection);
    const response = await fleet.post("/mcp", JSON.stringify(message), { accept: "application/json, text/event-stream" });
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  } catch (error) {
    if (error instanceof EmuFleetError) return withoutApp(message, error.message);
    throw error;
  }
}

function withoutApp({ id, method, params }: Message, reason: string): unknown {
  if (id === undefined || id === null) return null;
  const result = (value: unknown): unknown => ({ jsonrpc: "2.0", id, result: value });
  switch (method) {
    case "initialize": {
      const protocolVersion = PROTOCOLS.find((version) => version === params?.["protocolVersion"]) ?? PROTOCOLS[0];
      const { serverInfo, instructions } = standby;
      return result({ protocolVersion, capabilities: { tools: {} }, serverInfo, instructions });
    }
    case "ping":
      return result({});
    case "tools/list":
      return result({ tools: standby.tools });
    case "tools/call":
      return result({ isError: true, content: [{ type: "text", text: reason }] });
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}
