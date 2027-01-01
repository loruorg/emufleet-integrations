# EmuFleet integrations

Each folder is one package for another program's marketplace. All of them use the local API of the EmuFleet app
(`docs/api.md` in loruorg/emufleet).

- `client/` is private and is bundled into the TypeScript packages. Only it reads the token and talks HTTP. The Python
  plugin has its own client, because it has no dependencies except pytest.
- EmuFleet has no emulators any more. Never add or offer one. An app runs on a phone, and what it reads from a device belongs
  to the phone.
- A session or a test that changes a phone of the user brings its values back (`undo` in both clients). It never changes the
  country or the route of such a phone, because that cannot be brought back exactly.
- The app must prove that it holds the token before a client sends it (`GET /v1/proof`). Keep that.
- Each open app is a device of its own for adb, at an address such as `127.0.0.1:47500`, on the adb server of the user.
  The driver of Appium asks the server at `appium:adbPort` or 5037, and never reads `ANDROID_ADB_SERVER_PORT`.
- `mcp/src/standby.json` is what the bridge answers while the app is off. The stand-ins of the tests refuse every tool and
  argument that is not in it. After a release of the app that changes the tools, run `npm run tools -w emufleet-mcp` with the app
  open.
- The Appium plugin keeps nothing of a session in `this`. Appium 3 has one plugin object for sessions that start at the same
  time.
- The Appium plugin needs `@appium/base-plugin` as a dependency. `appium/plugin.js` resolves only for a plugin that has a
  `node_modules` folder of its own, and inside this repository it always resolves. Test the packed file outside of it.
- No telemetry, and no network destination except the app.

Before a push: the commands under "Develop" in the README. The Real app workflow then runs each package against the
released EmuFleet app and a real Android app, and keeps pictures of VS Code as an artifact.

Release: raise the version in the package (and in `mcp/server.json`), add the change to `vscode/CHANGELOG.md`, push, and run
the Publish workflow. A tag `v*` makes a GitHub release with the files of all packages.
