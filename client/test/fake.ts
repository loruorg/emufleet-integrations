import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import standby from "../../mcp/src/standby.json" with { type: "json" };
import type { App } from "../src/app.ts";
import type { Phone, Values } from "../src/phone.ts";

const TOKEN = "test-token";

export interface Call {
  tool: string;
  args: Record<string, unknown>;
}

export interface FakePhone extends Omit<Phone, "apps"> {
  device: Values;
  changed: string[];
}

export interface FakeEmuFleet extends AsyncDisposable {
  dataDir: string;
  calls: Call[];
  phones: FakePhone[];
  apps: App[];
  /** The names of the tools that were called. */
  tools(): string[];
}

export function fakeApp(over: Partial<App> = {}): App {
  return { id: "a1", phoneId: "p1", name: "Notes", package: "org.example.notes", version: "1.0", state: "stopped", adbAddress: null, needsRestart: false, ...over };
}

export function fakePhone(over: Partial<FakePhone> = {}): FakePhone {
  return {
    id: "p1",
    name: "Test",
    model_id: "google-pixel-8",
    country: "DE",
    route: { kind: "computer" },
    device: { battery: { percent: 80, status: "discharging" }, place: { latitude: 52.5, longitude: 13.4 }, network: { kind: "wifi" } },
    changed: [],
    ...over,
  };
}

const MODELS = [
  { id: "google-pixel-8", maker: "Google", name: "Pixel 8", year: 2023, kind: "phone" },
  { id: "google-pixel-8-pro", maker: "Google", name: "Pixel 8 Pro", year: 2023, kind: "phone" },
  { id: "samsung-galaxy-s24", maker: "Samsung", name: "Galaxy S24", year: 2024, kind: "phone" },
];
const ROUTES = { proxies: [{ id: "r1", name: "Berlin", protocol: "socks5" }], vpns: [{ id: "r2", name: "Office", protocol: "wireguard" }] };

class Refusal extends Error {
  readonly status: number;
  readonly kind: string;

  constructor(status: number, kind: string, message: string) {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

/** As the app: it has only its own tools, and refuses an argument that a tool does not have. */
function check({ tool, args }: Call): void {
  const known = standby.tools.find(({ name }) => name === tool);
  if (!known) throw new Refusal(404, "not_found", `Unknown tool: ${tool}`);
  const { properties, required } = known.inputSchema;
  const extra = Object.keys(args).find((name) => !(name in properties));
  const missing = (required as string[]).find((name) => !(name in args));
  if (extra ?? missing) throw new Refusal(400, "invalid_argument", `Invalid arguments for ${tool}: ${extra ?? missing}`);
}

async function text(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += String(chunk);
  return body;
}

/** An HTTP server that answers as the app does for the calls that the packages make. */
export async function fakeEmuFleet(options: { phones?: FakePhone[]; apps?: App[]; proof?: string } = {}): Promise<FakeEmuFleet> {
  const phones = options.phones ?? [fakePhone()];
  const apps = options.apps ?? [fakeApp()];
  const calls: Call[] = [];

  const phoneOf = (key: unknown): FakePhone => {
    const phone = phones.find(({ id, name }) => id === key || name === key);
    if (!phone) throw new Refusal(404, "not_found", `No phone has the id or name "${String(key)}". Call list_phones.`);
    return phone;
  };
  const appOf = (key: unknown): App => {
    const app = apps.find(({ id, name }) => id === key || name === key);
    if (!app) throw new Refusal(404, "not_found", `No app on this computer has the id or name "${String(key)}". Call list_computer_apps.`);
    return app;
  };
  const put = (app: App, phoneId: string): App => {
    const there = apps.find((one) => one.package === app.package && one.phoneId === phoneId);
    if (there) return there;
    const copy = fakeApp({ ...app, id: `a${apps.length + 1}`, phoneId, state: "stopped", adbAddress: null });
    apps.push(copy);
    return copy;
  };
  const short = (phone: FakePhone): object => {
    const copy: Partial<FakePhone> = { ...phone };
    delete copy.device;
    return copy;
  };
  const some = (phone: FakePhone, groups: string[]): object => ({
    ...short(phone),
    device: Object.fromEntries(groups.map((group) => [group, phone.device[group]])),
  });

  const tools: Record<string, (args: Record<string, unknown>) => unknown> = {
    list_computer_apps: () => ({ ready: true, setup: { state: "idle" }, apps }),
    add_computer_app: ({ phone_id }) => ({ app: put(fakeApp(), phone_id === undefined ? "p1" : phoneOf(phone_id).id), outcome: "exists" }),
    duplicate_computer_app: ({ app_id, phone_id }) => put(appOf(app_id), phoneOf(phone_id).id),
    update_computer_app: ({ app_id }) => {
      const app = appOf(app_id);
      const address = `127.0.0.1:${47500 + apps.indexOf(app)}`;
      if (!app.adbAddress) Object.assign(app, { adbAddress: address, needsRestart: app.state === "running" });
      return app;
    },
    open_computer_app: ({ app_id }) => Object.assign(appOf(app_id), { state: "running" }),
    close_computer_app: ({ app_id }) => {
      Object.assign(appOf(app_id), { state: "stopped", needsRestart: false });
      return { app_id, closed: true };
    },
    list_phones: () => ({
      phones: phones.map((phone) => ({ ...short(phone), apps: apps.filter(({ phoneId }) => phoneId === phone.id) })),
    }),
    list_phone_models: () => ({ models: MODELS }),
    list_routes: () => ROUTES,
    get_phone: ({ phone_id, groups }) => some(phoneOf(phone_id), groups as string[]),
    create_phone: ({ model_id, name, country = "US" }) => {
      const phone = fakePhone({ id: `p${phones.length + 1}`, model_id: String(model_id), name: String(name), country: String(country) });
      phones.push(phone);
      return short(phone);
    },
    update_phone: ({ phone_id, device = {}, route_id }) => {
      const phone = phoneOf(phone_id);
      if (typeof route_id === "string") phone.route = { kind: "route", routeId: route_id };
      for (const [group, change] of Object.entries(device as Values)) {
        phone.changed = phone.changed.filter((path) => change !== null || !path.startsWith(`${group}.`));
        phone.device[group] = change === null ? fakePhone().device[group] : { ...(phone.device[group] as object), ...(change as object) };
        for (const name of Object.keys(change ?? {})) phone.changed = [...new Set([...phone.changed, `${group}.${name}`])];
      }
      return some(phone, Object.keys(device as Values));
    },
    remove_phone: ({ phone_id }) => {
      const phone = phoneOf(phone_id);
      phones.splice(phones.indexOf(phone), 1);
      for (const app of apps.filter(({ phoneId }) => phoneId === phone.id)) apps.splice(apps.indexOf(app), 1);
      return { phone_id, removed: true };
    },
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
    try {
      check(call);
      const answer = tools[call.tool];
      if (!answer) throw new Error(`The stand-in has no answer for ${call.tool}.`);
      return reply(200, answer(call.args));
    } catch (error) {
      const { status, kind, message } = error instanceof Refusal ? error : new Refusal(500, "failed", String(error));
      return reply(status, { error: { kind, message } });
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

  const dataDir = mkdtempSync(join(tmpdir(), "emufleet-fake-"));
  const { port } = server.address() as AddressInfo;
  writeFileSync(join(dataDir, "api-token"), `${TOKEN}\n`);
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ api: { enabled: true, port } }));
  return {
    dataDir,
    calls,
    phones,
    apps,
    tools: () => calls.map(({ tool }) => tool),
    async [Symbol.asyncDispose]() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
