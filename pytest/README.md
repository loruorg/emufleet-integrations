# pytest-emufleet

A pytest plugin that gives your tests an Android emulator. It starts the device, loads a checkpoint before each test, and
keeps a screenshot and the log of each test that fails.

The emulators run in [EmuFleet](https://emufleet.com), a free, open-source app for macOS, Windows and Linux. It needs no
Android Studio.

## Setup

1. Install [EmuFleet](https://emufleet.com/download), create a device, and turn on the local API in Connect. In GitHub Actions,
   [setup-emufleet](https://github.com/loruorg/setup-emufleet) does this.
2. `pip install pytest-emufleet`
3. Name the device in `pyproject.toml`, as EmuFleet shows it:

```toml
[tool.pytest.ini_options]
emufleet_device = "Pixel 10"
```

```python
def test_the_app_opens(emufleet_device):
    emufleet_device.install("app-debug.apk")
    emufleet_device.launch("com.example.app")
    assert "com.example.app" in emufleet_device.shell("dumpsys activity activities | grep ResumedActivity")
```

The device is started when it is off, and stopped after the last test. A device that was on stays on.

## With Appium

```python
import pytest
from appium import webdriver
from appium.options.android import UiAutomator2Options


@pytest.fixture
def driver(emufleet_device):
    options = UiAutomator2Options().load_capabilities(emufleet_device.appium_capabilities)
    driver = webdriver.Remote("http://127.0.0.1:4723", options=options)
    yield driver
    driver.quit()
```

## With another tool that uses adb

```python
subprocess.run(["scrcpy"], env=os.environ | emufleet_device.adb_env)
```

## Options

| Command line | `pytest.ini` | |
| --- | --- | --- |
| `--emufleet-device` | `emufleet_device` | Name or id of the device |
| `--emufleet-checkpoint` | `emufleet_checkpoint` | Checkpoint that is loaded before each test. `@pytest.mark.emufleet_checkpoint("signed-in")` chooses another one for a test. The Android emulator sometimes ends during a load, and the plugin then restarts the device |
| `--emufleet-artifacts` | `emufleet_artifacts` | Folder for the screenshot and the log of each failed test |
| `--emufleet-headless` | `emufleet_headless` | Start the device without a window |

## Fixtures

- `emufleet_device`: the device, ready. It has `serial`, `install`, `launch`, `shell`, `tap`, `type_text`, `press`, `screenshot`, `log`
  and `load_checkpoint`. `call("battery", level=5)` runs any other tool of the
  [API](https://github.com/loruorg/emufleet/blob/main/docs/api.md). Points on the screen are fractions from 0 to 1.
- `emufleet`: the app, for tests that use more than one device: `emufleet.device("Pixel Tablet").boot()`.

MIT license. EmuFleet is not affiliated with Google.
