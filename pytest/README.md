# pytest-emufleet

A pytest plugin that opens your Android app on a phone for each test, without an emulator, and keeps a screenshot and the log of
each test that fails. A test can change the place, the battery and the network of the phone.

The apps run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux.

## Setup

1. Install [EmuFleet](https://emufleet.com/download), open one app in it, and turn on the local API in Connect. With the first app,
   EmuFleet downloads the Android files, about 700 MB. In GitHub Actions,
   [setup-emufleet](https://github.com/loruorg/setup-emufleet) does this.
2. `pip install pytest-emufleet`
3. Name the app in `pyproject.toml`:

```toml
[tool.pytest.ini_options]
emufleet_app = "app/build/outputs/apk/debug/app-debug.apk"
```

```python
def test_low_battery(emufleet_app, emufleet_phone):
    emufleet_phone.set_battery(5)
    emufleet_app.tap("text=Start recording")
    emufleet_app.wait_for("text~=battery is low")


def test_far_away(emufleet_app, emufleet_phone):
    emufleet_phone.set_place(48.14, 11.58)
    emufleet_app.tap("desc=Nearest shop")
    assert emufleet_app.wait_for("id=city")["text"] == "Munich"
```

The tests of a run share one new Google Pixel 8, which is removed after the last test. The app is opened for each test and closed
after it. Its data stays for the next test, and the values of the phone go back to what they were.

## Choose the phone

```python
import pytest


@pytest.mark.emufleet_phone("samsung-galaxy-s24", country="DE")
def test_on_a_galaxy(emufleet_app): ...


@pytest.mark.parametrize("model", ["google-pixel-8", "xiaomi-14", "samsung-galaxy-z-flip5"])
def test_on_each_model(emufleet, model):
    phone = emufleet.new_phone(model)
    app = phone.add_app("app-debug.apk")
    app.open()
    ...
    phone.remove()
```

`emufleet call list_phone_models` prints the models. In place of a model, the marker and the option `--emufleet-phone` take the
name of a phone that you made in EmuFleet. That phone is not removed.

With `--emufleet-fresh-phones`, each test gets a new phone, so it starts with an empty app.

## Options

| Command line | `pytest.ini` | |
| --- | --- | --- |
| `--emufleet-app` | `emufleet_app` | The path of an `.apk`, `.apks`, `.xapk` or `.apkm` file, or the name of an app in EmuFleet |
| `--emufleet-phone` | `emufleet_phone` | A model, or the name of a phone in EmuFleet. `google-pixel-8` by default |
| `--emufleet-fresh-phones` | `emufleet_fresh_phones` | A new phone for each test |
| `--emufleet-artifacts` | `emufleet_artifacts` | A folder for the screenshot and the log of each failed test |

## Fixtures

- `emufleet_app`: the app, open on `emufleet_phone`. It has `tap`, `type_text`, `press`, `wait_for`, `find`, `open_url`, `screenshot`,
  `log`, `shell`, `open` and `close`. `act("swipe", ...)` does any other
  [action](https://bareapk.com/docs/control), and that page also explains selectors such as `text=Save`.
- `emufleet_phone`: the phone. It has `set_place`, `set_battery`, `set_network`, `values`, `add_app` and `apps`. `change(region={"locale": "de-DE"})`
  changes any other value, and `call("move_phone", points=[...])` runs any [tool](https://emufleet.com/docs/tools) on the phone.
- `emufleet`: EmuFleet itself, with `phones`, `phone`, `new_phone` and `apps`, for tests with more than one phone.

## With Appium

```python
import pytest
from appium import webdriver
from appium.options.android import UiAutomator2Options


@pytest.fixture
def driver(emufleet_app):
    options = UiAutomator2Options().load_capabilities(emufleet_app.appium_capabilities)
    driver = webdriver.Remote("http://127.0.0.1:4723", options=options)
    yield driver
    driver.quit()
```

`emufleet_app.adb_env` is the environment for another tool that uses `adb`:
`subprocess.run([...], env=os.environ | emufleet_app.adb_env)`. Both need `adb` in `ANDROID_HOME` or on the PATH.

## Limits

The system is Android 14. Apps that need Google Play services, Google's device check or a proof from a hardware key do not run.
EmuFleet 0.4 or later.

MIT license. EmuFleet is not affiliated with Google.
