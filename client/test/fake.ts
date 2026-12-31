import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComputerApp } from "../src/computer-app.ts";
import type { Device } from "../src/device.ts";

const TOKEN = "test-token";

export interface Call {
  tool: string;
  args: Record<string, unknown>;
}

export interface FakeEmuFleet extends AsyncDisposable {
  dataDir: string;
  calls: Call[];
  devices: Device[];
  apps: ComputerApp[];
}

export function fakeApp(over: Partial<ComputerApp> = {}): ComputerApp {
  return { id: "a1", name: "Notes", package: "org.example.notes", state: "stopped", adbAddress: null, needsRestart: false, ...over };
}

export function fakeDevice(over: Partial<Device> = {}): Device {
  return {
    id: "d1",
    display_name: "Pixel 8",
    api_level: 36,
    abi: "x86_64",
    tag: "google_apis",
    status: "stopped",
    port: 0,
    error_message: null,
    ...over,
  };
}

class Refusal {
  readonly status: number;
  readonly kind: string;
  readonly message: string;

  constructor(status: number, kind: string, message: string) {
    this.status = status;
    this.kind = kind;
    this.message = message;
  }
}

async function text(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += String(chunk);
  return body;
}

/**
 * An HTTP server that answers as the app does for the calls that the packages make. A started device
 * is `booting` for one answer and then `running`. After a checkpoint, adb has no connection for one answer. `loads` says
 * how the next loads of a checkpoint end, when the emulator fails.
 */
export async function fakeEmuFleet(options: { devices?: Device[]; apps?: ComputerApp[]; proof?: string; loads?: "crash"[] } = {}): Promise<FakeEmuFleet> {
  const devices = options.devices ?? [fakeDevice()];
  const apps = options.apps ?? [fakeApp()];
  const calls: Call[] = [];

  let offline = false;

  const run = ({ tool, args }: Call): unknown => {
    if (tool === "list_devices") return devices;
    if (tool === "add_computer_app") return { app: { ...apps[0] }, outcome: "exists" };
    if (tool.endsWith("_computer_app")) {
      const app = apps.find((a) => a.id === args["app_id"] || a.name === args["app_id"]);
      if (!app) return new Refusal(404, "not_found", "No app has that id or name.");
      if (tool === "open_computer_app") app.state = "running";
      if (tool === "close_computer_app") Object.assign(app, { state: "stopped", needsRestart: false });
      if (tool === "update_computer_app" && !app.adbAddress) {
        Object.assign(app, { adbAddress: "127.0.0.1:47500", needsRestart: app.state === "running" });
      }
      return { ...app };
    }
    const device = devices.find((d) => d.id === args["device_id"] || d.display_name === args["device_id"]);
    if (!device) return null;
    if (tool === "load_snapshot") {
      if (options.loads?.shift() === "crash") return new Refusal(409, "not_running", "The emulator is not running.");
      if (args["name"] === "unknown") return new Refusal(404, "not_found", "There is no checkpoint with that name.");
      offline = true;
    }
    if (tool === "shell") {
      const answer = offline ? { exit_code: 1, stdout: "", stderr: "adb: device offline" } : { exit_code: 0, stdout: "", stderr: "" };
      offline = false;
      return answer;
    }
    if (tool === "start_device") Object.assign(device, { status: "booting", port: 5554 });
    else if (tool === "stop_device") Object.assign(device, { status: "stopped", port: 0 });
    else if (tool === "get_device" && device.status === "booting") {
      const now = { ...device };
      device.status = "running";
      return now;
    }
    return { ...device };
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const reply = (status: number, body: unknown): void => {
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    };
    if (url.pathname === "/v1/proof") {
      const hash = createHash("sha256").update(`emufleet-proof\0${url.searchParams.get("nonce")}\0${TOKEN}`);
      return reply(200, { proof: options.proof ?? hash.digest("hex") });
    }
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      return reply(401, { error: { kind: "unauthorized", message: "The token is wrong." } });
    }
    const body = JSON.parse(await text(request)) as Record<string, unknown>;
    if (url.pathname === "/mcp") return reply(200, { jsonrpc: "2.0", id: body["id"], result: { method: body["method"] } });
    const call = { tool: url.pathname.replace("/v1/tools/", ""), args: body };
    calls.push(call);
    const answer = run(call);
    if (answer instanceof Refusal) {
      return reply(answer.status, { error: { kind: answer.kind, message: answer.message } });
    }
    if (answer === null) return reply(404, { error: { kind: "not_found", message: "No device has that id or name." } });
    return reply(200, answer);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

  const dataDir = mkdtempSync(join(tmpdir(), "emufleet-fake-"));
  const { port } = server.address() as AddressInfo;
  writeFileSync(join(dataDir, "api-token"), `${TOKEN}\n`);
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ sdk_path: null, api: { enabled: true, port } }));
  return {
    dataDir,
    calls,
    devices,
    apps,
    async [Symbol.asyncDispose]() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
