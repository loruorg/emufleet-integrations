const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const vscode = require("vscode");

const { APK, SHOTS, SOURCE, WORK } = process.env;
const run = (command, ...args) => vscode.commands.executeCommand(`emufleet.${command}`, ...args);

async function until(what, check, seconds = 20) {
  console.log(`Waiting for ${what}`);
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = await check();
    if (value) return value;
    assert.ok(Date.now() < end, `not in ${seconds} s: ${what}`);
    await sleep(200);
  }
}

async function shot(file) {
  if (!SHOTS) return;
  await sleep(1500);
  execFileSync("scrot", ["--overwrite", join(SHOTS, `${file}.png`)]);
}

const xdotool = (...args) => execFileSync("xdotool", args);

/** VS Code on the left, the app on the right, and nothing of EmuFleet itself, for the pictures. */
function arrange(app) {
  xdotool("search", "--onlyvisible", "--name", "^EmuFleet$", "windowminimize");
  xdotool("search", "--onlyvisible", "--name", "Visual Studio Code", "windowmove", "0", "0", "windowsize", "1010", "900");
  xdotool("search", "--onlyvisible", "--name", `^${app.name}$`, "windowmove", "1019", "40");
}

/** Answers the questions of a command, as a person does with the keyboard. */
async function answer(...keys) {
  // An app that opens takes the keyboard.
  xdotool("search", "--onlyvisible", "--name", "Visual Studio Code", "windowactivate", "--sync");
  for (const key of keys) {
    await sleep(700);
    if (key.startsWith("key:")) xdotool("key", key.slice(4));
    else xdotool("type", "--delay", "20", key);
  }
}

/** A call to EmuFleet without the extension, to see what the extension did. */
async function tool(tool, args = {}) {
  const data = process.env.EMUFLEET_DATA_DIR ?? join(process.env.HOME, ".local/share/emufleet");
  const { api } = JSON.parse(readFileSync(join(data, "config.json"), "utf8"));
  const response = await fetch(`http://127.0.0.1:${api?.port ?? 47321}/v1/tools/${tool}`, {
    method: "POST",
    headers: { authorization: `Bearer ${readFileSync(join(data, "api-token"), "utf8").trim()}` },
    body: JSON.stringify(args),
  });
  const body = await response.json();
  assert.ok(response.ok, JSON.stringify(body));
  return body;
}
const phones = async () => (await tool("list_phones")).phones;

exports.run = async () => {
  const before = await phones();
  const pixel = await tool("create_phone", { model_id: "google-pixel-8", name: "Checkout test", country: "DE" });
  const now = async () => (await phones()).find(({ id }) => id === pixel.id);
  const values = async () => (await tool("get_phone", { phone_id: pixel.id, groups: ["battery", "place", "network"] })).device;
  try {
    await vscode.extensions.getExtension("emufleet.emufleet").activate();
    await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(SOURCE));
    await vscode.commands.executeCommand("emufleet.phones.focus");

    // The file of the explorer, and the phone with the keyboard.
    const opening = run("openFile", vscode.Uri.file(APK));
    await shot("phone");
    await answer("Checkout", "key:Return");
    await opening;
    const app = (await now()).apps[0];
    assert.equal(app.state, "running");
    if (SHOTS) arrange(app);

    await run("showLog", { app });
    const log = () => vscode.workspace.textDocuments.find(({ uri }) => uri.scheme === "output" && uri.path.includes(app.name));
    await until("the log", () => log()?.getText().includes("["));
    await shot("log");
    const lines = log().getText().split("\n");
    await sleep(2500);
    const later = log().getText().split("\n");
    assert.deepEqual(later.slice(0, lines.length - 1), lines.slice(0, -1), "a line is there twice");

    const battery = run("changePhone", { phone: await now() });
    await shot("values");
    await answer("Battery", "key:Return", "key:ctrl+a", "5", "key:Return", "Charging", "key:Return");
    await battery;
    assert.deepEqual([(await values()).battery.percent, (await values()).battery.status], [5, "charging"]);
    const place = run("changePhone", { phone: await now() });
    await answer("Place", "key:Return", "key:ctrl+a", "48.8584, 2.2945", "key:Return");
    await place;
    assert.equal((await values()).place.latitude, 48.8584);
    const network = run("changePhone", { phone: await now() });
    await answer("Network", "key:Return", "Offline", "key:Return");
    await network;
    assert.equal((await values()).network.kind, "none");
    const country = run("changePhone", { phone: await now() });
    await answer("Country", "key:Return", "France", "key:Return");
    await country;
    assert.equal((await now()).country, "FR");
    const internet = run("changePhone", { phone: await now() });
    await answer("Internet", "key:Return", "key:Return");
    await internet;
    assert.deepEqual((await now()).route, { kind: "computer" });

    const picture = run("screenshot", { app });
    await answer("key:Return");
    await picture;
    assert.equal(readdirSync(WORK).filter((file) => file.endsWith(".png")).length, 1);
    await shot("screenshot");

    // The same build again, chosen from the workspace, while the app is open.
    const again = run("openFile", { phone: await now() });
    await answer("app-debug", "key:Return");
    await again;
    assert.equal((await now()).apps.length, 1);

    await run("close", { app });
    assert.equal((await now()).apps[0].state, "stopped");
    await run("open", { app });
    assert.equal((await now()).apps[0].state, "running");

    const making = run("newPhone");
    await answer("Galaxy S24 Ultra", "key:Return");
    await making;
    const made = (await phones()).filter(({ id }) => ![pixel, ...before].some((phone) => phone.id === id));
    assert.deepEqual(made.map(({ model_id }) => model_id), ["samsung-galaxy-s24-ultra"]);
    await tool("remove_phone", { phone_id: made[0].id });
  } finally {
    await tool("remove_phone", { phone_id: pixel.id });
  }
};
