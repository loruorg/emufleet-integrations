# EmuFleet: Android emulators in VS Code

Create, start and use Android emulators without leaving the editor, and without Android Studio.

![The EmuFleet device list, Dart code, the live screen of a Pixel 8 and its log in VS Code](https://raw.githubusercontent.com/loruorg/emufleet-integrations/main/vscode/store/screen.png)

The emulators run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux. It downloads
Google's emulator and system images for you.

## Setup

1. Install [EmuFleet](https://emufleet.com/download) and open it once.
2. Turn on the local API in Connect, or run `emufleet api on` in a terminal.
3. Open the EmuFleet view in the side bar.

## What you can do

- Start and stop devices, and create one from 360 models.
- See the live screen in an editor tab. Click, drag and type on it.
- Right-click an APK, APKS, XAPK or APKM file and choose Install an App on a Device.
- Read logcat in the Output view, with its level menu and filter.
- Save a checkpoint and go back to it.
- Open a deep link, set the location, take a screenshot.

## Flutter, React Native, Expo and Maestro

Turn on `emufleet.terminal.useDevices`. `flutter run`, `npx expo run:android` and `npx react-native run-android` in a new terminal
then find the devices of EmuFleet. EmuFleet has its own adb server on port 5137, and the setting points these tools at it.
[Setup for each tool](https://emufleet.com/integrations/adb-tools), Maestro included.

## Agents

The extension gives the agents in VS Code the MCP server of EmuFleet, with 60 tools. An agent can start a device,
install your build, tap through a screen and read the log. Start the server under MCP: List Servers.

## Privacy

No telemetry and no account. The extension talks only to the app on your computer.

MIT license. EmuFleet is not affiliated with Google or Microsoft.
