# appium-emufleet-plugin

An Appium plugin that starts an Android emulator, or one app without an emulator, for each session and stops it at the
end. Both run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux.

You need no Android Studio, no `ANDROID_HOME` and no Java for a UiAutomator2 session: EmuFleet has its own Android SDK, and
the plugin points Appium at it.

## Setup

1. Install [EmuFleet](https://emufleet.com/download), create a device, and turn on the local API in Connect. In GitHub Actions,
   [setup-emufleet](https://github.com/loruorg/setup-emufleet) does this.
2. Install the driver and the plugin, and start Appium with it:

```sh
appium driver install uiautomator2
appium plugin install --source=npm appium-emufleet-plugin
appium --use-plugins=emufleet
```

3. Name the device in the capabilities of your test, as EmuFleet shows it:

```json
{
  "platformName": "Android",
  "appium:automationName": "UiAutomator2",
  "appium:app": "/path/to/app-debug.apk",
  "emufleet:device": "Pixel 10"
}
```

The plugin sets `appium:udid` and `appium:adbPort` for the driver. A session with no `emufleet:` capability is not changed, so
USB phones and other emulators work beside it.

## An app without an emulator

EmuFleet 0.4 opens Android apps as programs of your computer. Such an app is ready for a session in seconds. Name the app as
EmuFleet shows it, or give the path of an APK:

```json
{
  "platformName": "Android",
  "appium:automationName": "UiAutomator2",
  "emufleet:app": "Notes"
}
```

Open one app in EmuFleet before your first session, because EmuFleet then downloads the Android files. The plugin uses the
`adb` of `ANDROID_HOME`. Apps that need Google Play services run only on an emulator.

## Capabilities

| Capability | Default | |
| --- | --- | --- |
| `emufleet:device` | this or `app` | The name or the id of a device in EmuFleet |
| `emufleet:app` | this or `device` | The name, the package or the id of an app in EmuFleet, or the path of an `.apk`, `.apks`, `.xapk` or `.apkm` file |
| `emufleet:checkpoint` | none | A checkpoint that is loaded before the session, so that each session starts from the same state. Save it in EmuFleet. The Android emulator sometimes ends during a load, and the plugin then restarts the device |
| `emufleet:headless` | `false` | Start the device without a window |
| `emufleet:bootTimeout` | `300` | Seconds to wait for Android |
| `emufleet:keepRunning` | `false` | Leave the device or the app on after the session. One that was on before the session stays on in each case |

The first start of a device takes about a minute. The later ones are faster, because EmuFleet saves the state of a
device when it stops.

## Versions

Appium 4, or Appium 3 with the driver `uiautomator2@8`. EmuFleet 0.2 or later, and 0.4 or later for `emufleet:app`. The plugin runs on the computer that runs EmuFleet.

MIT license. EmuFleet is not affiliated with Google or the Appium project.
