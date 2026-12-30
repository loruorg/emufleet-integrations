# EmuFleet integrations

Plugins that connect test tools, editors and AI clients to [EmuFleet](https://emufleet.com), a free, open-source app that
runs Android emulators on macOS, Windows and Linux without Android Studio.

| Folder | For | What it does |
| --- | --- | --- |
| [vscode](vscode) | VS Code, Cursor and other editors on Code OSS | Device list, live screen in an editor tab, app installs, logcat, checkpoints, MCP server for agents |
| [appium](appium) | Appium 3 and 4 | Starts the device of a session, from a checkpoint if you want one, and stops it at the end |
| [pytest](pytest) | pytest 8 and later | Fixtures for a running device, a checkpoint before each test, a screenshot and the log of each failed test |
| [loruorg/setup-emufleet](https://github.com/loruorg/setup-emufleet) | GitHub Actions | Starts a device in a job |
| [mcp](mcp) | MCP clients | Stdio server that passes the 60 tools of the app to an AI client |

Each of them talks to the [local API](https://github.com/loruorg/emufleet/blob/main/docs/api.md) of the app on
`127.0.0.1`. Turn it on in EmuFleet under Connect. Nothing is sent to another computer.

Setup guides: [emufleet.com/integrations](https://emufleet.com/integrations). The files to install are in the
[releases](https://github.com/loruorg/emufleet-integrations/releases).

## Develop

You need Node.js 24 or later, and [uv](https://docs.astral.sh/uv/) for the pytest plugin.

```sh
npm ci
npm run lint && npm run check-types && npm test && npm run build
cd pytest && uv run ruff check . && uv run mypy && uv run pytest
```

These tests use a stand-in for the app. The [Real app workflow](.github/workflows/real-app.yml) runs each package against
EmuFleet and a real device.

## Star History

<a href="https://gitdebt.com/loruorg/emufleet-integrations?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/loruorg/emufleet-integrations/chart.svg?theme=dark&animate=1" />
    <img alt="Cumulative GitHub stars for loruorg/emufleet-integrations over time" src="https://api.gitdebt.com/api/repos/loruorg/emufleet-integrations/chart.svg?theme=light&animate=1" />
  </picture>
</a>

## Contributors

<a href="https://gitdebt.com/loruorg/emufleet-integrations?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/loruorg/emufleet-integrations/stats/contributors.svg?theme=dark&animate=1" />
    <img alt="Everyone who has landed commits in loruorg/emufleet-integrations, ranked by commit count" src="https://api.gitdebt.com/api/repos/loruorg/emufleet-integrations/stats/contributors.svg?theme=light&animate=1" />
  </picture>
</a>

## License

[MIT](LICENSE). Android is a trademark of Google LLC. EmuFleet is not affiliated with Google, Microsoft or the Appium project.
