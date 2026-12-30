# EmuFleet integrations

Each folder is one package for another program's marketplace. All of them use the local API of the EmuFleet app
(`docs/api.md` in loruorg/emufleet).

- `client/` is private and is bundled into the TypeScript packages. Only it reads the token and talks HTTP. The Python
  plugin has its own client, because it has no dependencies except pytest.
- The app must prove that it holds the token before a client sends it (`GET /v1/proof`). Keep that.
- EmuFleet has its own adb server on port 5137. A tool that uses the default port sees its devices as `unauthorized`.
- `mcp/src/standby.json` is what the bridge answers while the app is off. After a release of the app that changes the tools,
  run `npm run tools -w emufleet-mcp` with the app open.
- The user-facing word for a snapshot is "checkpoint", as in the app.
- The Appium plugin needs `@appium/base-plugin` as a dependency. `appium/plugin.js` resolves only for a plugin that has a
  `node_modules` folder of its own, and inside this repository it always resolves. Test the packed file outside of it.
- No telemetry, and no network destination except the app.

Before a push: the commands under "Develop" in the README. The Real app workflow then runs each package against the
released EmuFleet app and a real device, and keeps pictures of the VS Code window as an artifact.

Release: raise the version in the package (and in `mcp/server.json`), add the change to `vscode/CHANGELOG.md`, push, and run
the Publish workflow. A tag `v*` makes a GitHub release with the files of all packages.
