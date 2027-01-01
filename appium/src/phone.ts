import { EmuFleetError, isAppFile, isNamed, undo, type App, type EmuFleet, type Phone } from "@emufleet/client";
import { onlyNew, type Request } from "./capabilities.ts";

/** How EmuFleet shows a phone that a session made. */
const NAME = "Appium session";

/** Undoes one step at the end of a session. */
export type End = () => Promise<unknown>;

/**
 * Makes the phone ready that a session asks for, and puts its app there. `ends` gets what undoes each step as soon as
 * the step is done, so that a session that fails in the middle leaves nothing behind.
 */
export async function prepare(fleet: EmuFleet, request: Request, ends: End[]): Promise<App> {
  const phone = request.phone === null ? null : await choosePhone(fleet, request.phone, request, ends);
  const app = await putApp(fleet, request.app, phone);
  const groups = Object.keys(request.values);
  if (groups.length > 0) {
    const before = await fleet.phoneValues(app.phoneId, groups);
    await fleet.changePhone(app.phoneId, request.values);
    ends.push(async () => {
      const now = await fleet.reconnect();
      for (const device of undo(before, groups)) await now.changePhone(app.phoneId, device);
    });
  }
  return app;
}

async function choosePhone(fleet: EmuFleet, key: string, { country, route }: Request, ends: End[]): Promise<Phone> {
  const phones = await fleet.phones();
  const named = phones.filter((phone) => phone.id === key || phone.name.toLowerCase() === key.toLowerCase());
  if (named.length > 1) throw new EmuFleetError("invalid", `${named.length} phones have the name ${key}. Rename one of them, or use the id of a phone.`);
  if (named[0]) {
    if (country !== null) throw onlyNew("country");
    if (route !== null) throw onlyNew("route");
    return named[0];
  }
  const models = await fleet.phoneModels();
  const model = models.find(({ id }) => id === key);
  if (!model) {
    const near = models.filter(({ id, maker, name }) => `${id} ${maker} ${name}`.toLowerCase().includes(key.toLowerCase())).map(({ id }) => id);
    const hint = near.length > 0 ? `For a new phone, use its model: ${near.join(", ")}.` : "For a new phone, use a model from: emufleet call list_phone_models";
    throw new EmuFleetError("not_found", `EmuFleet has no phone with the name ${key}. Its phones: ${phones.map(({ name }) => name).join(", ")}. ${hint}`);
  }
  const routeId = route === null ? null : await findRoute(fleet, route);
  const phone = await fleet.tool<Phone>("create_phone", { model_id: model.id, name: NAME, ...(country !== null && { country }) });
  ends.push(async () => (await fleet.reconnect()).tool("remove_phone", { phone_id: phone.id }));
  // Without a country of its own, the phone is where the route leaves.
  if (routeId !== null) await fleet.tool("update_phone", { phone_id: phone.id, route_id: routeId, follows_route: country === null });
  return phone;
}

async function findRoute(fleet: EmuFleet, key: string): Promise<string> {
  const routes = await fleet.routes();
  const found = routes.find(({ id, name }) => id === key || name.toLowerCase() === key.toLowerCase());
  if (found) return found.id;
  throw new EmuFleetError("not_found", `EmuFleet has no proxy or VPN with the name ${key}. It has: ${routes.map(({ name }) => name).join(", ") || "none"}.`);
}

async function putApp(fleet: EmuFleet, key: string, phone: Phone | null): Promise<App> {
  if (isAppFile(key)) return fleet.addApp(key, phone?.id);
  const fitting = (await fleet.apps()).filter((app) => isNamed(app, key));
  const [first] = fitting;
  if (!first) throw new EmuFleetError("not_found", `EmuFleet has no app with the name ${key}. Add it there, or give the path of its APK.`);
  if (phone === null) {
    if (fitting.length === 1) return first;
    throw new EmuFleetError("invalid", `${key} is on ${fitting.length} phones. Choose one with emufleet:phone.`);
  }
  return fitting.find((app) => app.phoneId === phone.id) ?? (await fleet.tool<App>("duplicate_computer_app", { app_id: first.id, phone_id: phone.id }));
}
