# EmuFleet: Android apps in VS Code

Open an APK from your workspace in a window of its own, on a phone that you choose, without an emulator and without Android Studio.

![The list of phones in VS Code with the place, battery, network and country of one of them, the log of an app, and the window of the app](https://raw.githubusercontent.com/loruorg/emufleet-integrations/main/vscode/store/screen.png)

The apps run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux. A phone there is a model such
as Google Pixel 8, Galaxy S24 or Xiaomi 14, with its own apps, place, battery, network, SIM and language.

## Setup

1. Install [EmuFleet](https://emufleet.com/download) and open it once.
2. Turn on the local API in Connect, or run `emufleet api on` in a terminal.
3. Open the EmuFleet view in the side bar.

## What you can do

- Right-click an APK, APKS, XAPK or APKM file and choose Open an APK on a Phone. The command palette lists the builds in your
  workspace, the newest first. A new build keeps the data of the app.
- Make a phone from a model.
- Change the place, battery, network, country or proxy of a phone. Open apps see it at once.
- Read the log of an app in the Output view, with its level menu and filter.
- Take a screenshot, open a link or a deep link, and close the app.

## Agents

The extension gives the agents in VS Code the MCP server of EmuFleet, with 26 tools. An agent can open your build, tap through a
screen, change the phone and read the log. Start the server under MCP: List Servers.

## Limits

The system is Android 14. Apps that need Google Play services, Google's device check or a proof from a hardware key do not run.
EmuFleet 0.4 or later.

## Privacy

No telemetry and no account. The extension talks only to EmuFleet on your computer.

MIT license. EmuFleet is not affiliated with Google or Microsoft.
