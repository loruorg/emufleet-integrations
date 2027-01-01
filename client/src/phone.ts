import type { App } from "./app.ts";

/** A phone in EmuFleet, without the values that its apps read. */
export interface Phone {
  id: string;
  name: string;
  /** Such as `google-pixel-8`. */
  model_id: string;
  /** Two big letters. */
  country: string;
  route: { kind: "computer" } | { kind: "route"; routeId: string };
  apps: Pick<App, "id" | "name" | "package" | "state">[];
}

/** What apps read from a phone, by group: `{ battery: { percent: 20 } }`. */
export type Values = Record<string, unknown>;

/** Some groups of a phone, with the paths of the values that a person has changed, such as `battery.percent`. */
export interface PhoneValues {
  device: Values;
  changed: string[];
}

export interface PhoneModel {
  id: string;
  maker: string;
  /** Without the maker: `Pixel 8`. */
  name: string;
  year: number;
  kind: "phone" | "tablet" | "foldable" | (string & {});
}

export interface Route {
  id: string;
  name: string;
  protocol: string;
}

function read(values: Values, path: string[]): unknown {
  let value: unknown = values;
  for (const name of path) value = (value as Values | undefined)?.[name];
  return value;
}

function write(values: Values, path: string[], value: unknown): void {
  const [name = "", ...rest] = path;
  if (rest.length === 0) values[name] = value;
  else write((values[name] ??= {}) as Values, rest, value);
}

/**
 * The changes, one after the other, that bring these groups of a phone back to what they were `before`. Null gives the
 * phone its own value back, so only what a person had changed is written again.
 */
export function undo(before: PhoneValues, groups: string[]): Values[] {
  const old: Values = {};
  for (const path of before.changed.map((text) => text.split("."))) {
    if (groups.includes(path[0] ?? "")) write(old, path, read(before.device, path));
  }
  const own = Object.fromEntries(groups.map((group) => [group, null]));
  return Object.keys(old).length > 0 ? [own, old] : [own];
}
