import type { EmuFleet, Phone } from "@emufleet/client";
import * as vscode from "vscode";
import { countryName } from "./phone-list.ts";

interface Now {
  place: { latitude: number; longitude: number };
  battery: { percent: number; status: string };
  network: { kind: string };
}

const NETWORKS = [
  { label: "Wi-Fi", value: "wifi" },
  { label: "Mobile network", value: "mobile" },
  { label: "Offline", value: "none" },
];

/** What the user chose, as arguments of `update_phone`. Undefined when they closed a question. */
type Change = Record<string, unknown> | undefined;

/** Shows the values that people change often, asks for one of them and changes it. Open apps see it at once. */
export async function changePhone(app: EmuFleet, phone: Phone): Promise<void> {
  const [{ device }, routes] = await Promise.all([app.phoneValues(phone.id, ["place", "battery", "network"]), app.routes()]);
  const { place, battery, network } = device as unknown as Now;
  const { route } = phone;
  const routeName = route.kind === "route" ? routes.find(({ id }) => id === route.routeId)?.name : undefined;
  const choices = [
    { label: "Place", description: `${place.latitude}, ${place.longitude}`, ask: () => askPlace(place) },
    { label: "Battery", description: `${battery.percent} %${battery.status === "charging" ? ", charging" : ""}`, ask: () => askBattery(battery) },
    { label: "Network", description: NETWORKS.find(({ value }) => value === network.kind)?.label ?? network.kind, ask: askNetwork },
    { label: "Country", description: countryName(phone.country), ask: () => askCountry(app) },
    {
      label: "Internet",
      description: routeName ?? "Connection of this computer",
      ask: async (): Promise<Change> => {
        const items = [{ label: "Connection of this computer", id: null }, ...routes.map(({ id, name, protocol }) => ({ label: name, description: protocol, id }))];
        const chosen = await vscode.window.showQuickPick(items, { placeHolder: "Proxies and VPNs are added in EmuFleet, under Connect" });
        return chosen && { route_id: chosen.id };
      },
    },
  ];
  const choice = await vscode.window.showQuickPick(choices, { title: phone.name, placeHolder: "What its apps see" });
  const change = await choice?.ask();
  if (change) await app.tool("update_phone", { phone_id: phone.id, ...change });
}

async function askPlace(now: Now["place"]): Promise<Change> {
  const text = await vscode.window.showInputBox({
    prompt: "Latitude and longitude",
    value: `${now.latitude}, ${now.longitude}`,
    validateInput: (value) => (parsePlace(value) ? null : "Write two numbers, such as 48.8584, 2.2945"),
  });
  const place = parsePlace(text ?? "");
  return place && { device: { place } };
}

async function askBattery(now: Now["battery"]): Promise<Change> {
  const text = await vscode.window.showInputBox({
    prompt: "Battery in percent",
    value: String(now.percent),
    validateInput: (value) => (/^(100|\d{1,2})$/.test(value) ? null : "Write a number from 0 to 100"),
  });
  if (!text) return undefined;
  const items = [
    { label: "On battery", status: "discharging", plugged: "none" },
    { label: "Charging", status: "charging", plugged: "ac" },
  ];
  const chosen = await vscode.window.showQuickPick(items, { placeHolder: `${text} %` });
  return chosen && { device: { battery: { percent: Number(text), status: chosen.status, plugged: chosen.plugged } } };
}

async function askNetwork(): Promise<Change> {
  const chosen = await vscode.window.showQuickPick(NETWORKS, { placeHolder: "Network" });
  return chosen && { device: { network: { kind: chosen.value } } };
}

async function askCountry(app: EmuFleet): Promise<Change> {
  const { countries } = await app.tool<{ countries: string[] }>("list_phone_countries");
  const items = countries.map((code) => ({ label: countryName(code), description: code, code }));
  items.sort((one, other) => one.label.localeCompare(other.label));
  const chosen = await vscode.window.showQuickPick(items, { placeHolder: "It brings a SIM, a language, a time zone and a place from there" });
  return chosen && { country: chosen.code };
}

function parsePlace(text: string): { latitude: number; longitude: number } | undefined {
  const [latitude = Number.NaN, longitude = Number.NaN, ...rest] = text.split(",").map((part) => (part.trim() ? Number(part) : Number.NaN));
  const valid = rest.length === 0 && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return valid ? { latitude, longitude } : undefined;
}
