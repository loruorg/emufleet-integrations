# appium-emufleet-plugin

An Appium plugin that opens an Android app for each session and closes it at the end, without an emulator. The app runs in
[EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux. You choose the phone that it runs on: a
new Google Pixel, Samsung or Xiaomi for each session, or a phone that you made in EmuFleet.

## Setup

1. Install [EmuFleet](https://emufleet.com/download), open one app in it, and turn on the local API in Connect. With the first app,
   EmuFleet downloads the Android files, about 700 MB. In GitHub Actions,
   [setup-emufleet](https://github.com/loruorg/setup-emufleet) does this.
2. Set `ANDROID_HOME` to an Android SDK with `platform-tools`. The driver of Appium needs it too.
3. Install the driver and the plugin, and start Appium with it:

```sh
appium driver install uiautomator2
appium plugin install --source=npm appium-emufleet-plugin
appium --use-plugins=emufleet
```

4. Name the app and the phone in the capabilities of your test:

```json
{
  "platformName": "Android",
  "appium:automationName": "UiAutomator2",
  "emufleet:app": "/path/to/app-debug.apk",
  "emufleet:phone": "samsung-galaxy-s24",
  "emufleet:country": "DE",
  "emufleet:battery": { "percent": 15 }
}
```

This session gets a new Galaxy S24 in Germany with 15 percent battery. The phone is removed when the session ends, so the next
session starts with an empty app.

The plugin sets `appium:udid` for the driver. A session with no `emufleet:` capability is not changed, so USB phones work
beside it.

## Capabilities

| Capability | |
| --- | --- |
| `emufleet:app` | Required. The path of an `.apk`, `.apks`, `.xapk` or `.apkm` file, or the name, the package or the id of an app in EmuFleet |
| `emufleet:phone` | A model for a new phone, such as `google-pixel-8`, or the name of a phone in EmuFleet. Without it, the app opens on the phone that it is on, and a file goes to the phone that was used last. `emufleet call list_phone_models` prints the models |
| `emufleet:place` | `{"latitude": 48.14, "longitude": 11.58}` |
| `emufleet:battery` | `{"percent": 15, "status": "charging"}` |
| `emufleet:network` | `{"kind": "none"}` takes the app offline. `wifi` and `mobile` are the other kinds |
| `emufleet:country` | For a new phone: two letters, such as `DE`. It brings a SIM, a language, a time zone and a place. Without it, the phone is in the country of this computer, or where its route leaves |
| `emufleet:route` | For a new phone: the name of a proxy or VPN in EmuFleet |
| `emufleet:keepRunning` | `true` leaves the app open and the phone as it is after the session |

`emufleet:place`, `emufleet:battery` and `emufleet:network` take every value of these groups in
[update_phone](https://emufleet.com/docs/tools). A phone that you made gets its own values back after the session. An app that the
session put on it stays there, and an app that was open before the session stays open.

Several sessions can run at the same time, each on a phone of its own.

## Limits

The system is Android 14. Apps that need Google Play services, Google's device check or a proof from a hardware key do not run.

Appium 4, or Appium 3 with the driver `uiautomator2@8`. EmuFleet 0.4 or later. The plugin runs on the computer that runs
EmuFleet.

MIT license. EmuFleet is not affiliated with Google or the Appium project.
