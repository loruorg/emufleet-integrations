import type { Uri, Webview } from "vscode";

export type ToPage = { kind: "picture"; data: string } | { kind: "problem"; text: string };

export interface FromPage {
  tool: "tap" | "swipe" | "type_text" | "press_key" | "rotate";
  args: Record<string, unknown>;
}

const BUTTONS = [
  ["press_key", "BACK", "Back", "M15 5l-7 7 7 7"],
  ["press_key", "HOME", "Home", "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"],
  ["press_key", "APP_SWITCH", "Recent apps", "M6 6h12v12H6z"],
  ["rotate", "", "Rotate", "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"],
  ["press_key", "VOLUME_DOWN", "Volume down", "M4 10v4h3l5 4V6l-5 4zM16 12h5"],
  ["press_key", "VOLUME_UP", "Volume up", "M4 10v4h3l5 4V6l-5 4zM16 12h5M18.500 9.500v5"],
  ["press_key", "POWER", "Power", "M12 4v8M7 7a7 7 0 1 0 10 0"],
] as const;

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

export function page(webview: Webview, media: Uri, name: string, nonce: string): string {
  const file = (path: string): string => webview.asWebviewUri(media.with({ path: `${media.path}/${path}` })).toString();
  const buttons = BUTTONS.map(
    ([tool, key, label, path]) =>
      `<button type="button" data-tool="${tool}" data-key="${key}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`,
  ).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${file("screen.css")}">
<title>${escape(name)}</title>
</head>
<body>
<main>
<p id="problem" role="status">Connecting to ${escape(name)}</p>
<img id="screen" alt="Screen of ${escape(name)}" tabindex="0" draggable="false" hidden>
</main>
<nav aria-label="Device buttons">${buttons}</nav>
<script nonce="${nonce}" src="${file("screen.js")}"></script>
</body>
</html>`;
}
