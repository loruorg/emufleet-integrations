/**
 * Runs suite.cjs in a real VS Code with the packaged extension. EmuFleet must run on this computer with
 * its API on, and with a device named as `EMUFLEET_TEST_DEVICE`. `SHOTS` is a folder for pictures of the
 * window (Linux with ImageMagick).
 */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

/** Something to see in the pictures. */
const MAIN = `import 'package:flutter/material.dart';

void main() => runApp(const App());

class App extends StatelessWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Trail Log',
      theme: ThemeData(colorSchemeSeed: Colors.teal),
      home: const TripList(),
    );
  }
}

class TripList extends StatefulWidget {
  const TripList({super.key});

  @override
  State<TripList> createState() => _TripListState();
}

class _TripListState extends State<TripList> {
  final _trips = <String>['Lake loop', 'North ridge'];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Trips')),
      body: ListView(
        children: [for (final trip in _trips) ListTile(title: Text(trip))],
      ),
    );
  }
}
`;

const root = fileURLToPath(new URL("../..", import.meta.url));
const [vsix] = (await readdir(`${root}build`)).filter((file) => file.endsWith(".vsix"));
const folder = await mkdtemp(join(tmpdir(), "emufleet-vscode-"));
execFileSync("unzip", ["-q", `${root}build/${vsix}`, "-d", folder]);
const work = join(folder, "my-app");
await mkdir(join(work, "lib"), { recursive: true });
await writeFile(join(work, "lib/main.dart"), MAIN);
await mkdir(join(folder, "user/User"), { recursive: true });
await writeFile(
  join(folder, "user/User/settings.json"),
  JSON.stringify({
    "security.workspace.trust.enabled": false,
    "workbench.startupEditor": "none",
    "editor.minimap.enabled": false,
    "chat.commandCenter.enabled": false,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "workbench.colorTheme": process.env.THEME ?? "Default Dark Modern",
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
  }),
);
try {
  await runTests({
    version: process.env.VSCODE_VERSION ?? "stable",
    extensionDevelopmentPath: `${folder}/extension`,
    extensionTestsPath: `${root}test/editor/suite.cjs`,
    extensionTestsEnv: { WORK: work, SHOTS: process.env.SHOTS, EMUFLEET_TEST_DEVICE: process.env.EMUFLEET_TEST_DEVICE ?? "Pixel 8" },
    launchArgs: [work, `--user-data-dir=${folder}/user`, "--disable-gpu", "--no-sandbox"],
  });
} finally {
  await rm(folder, { recursive: true, force: true });
}
