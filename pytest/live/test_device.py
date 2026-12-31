"""Runs on a real device: `uv run pytest live --emufleet-device "<name>"` with the EmuFleet app open."""

from __future__ import annotations

import os
import re
import signal
import subprocess
import sys
import time
from collections.abc import Iterator

import pytest

from pytest_emufleet import Device, EmuFleet

NOTE = "/data/local/tmp/note.txt"


@pytest.fixture(scope="module", autouse=True)
def checkpoint(emufleet_session_device: Device) -> Iterator[None]:
    """A state that the tests go back to, without the file that a test leaves."""
    emufleet_session_device.shell(f"rm -f {NOTE}")
    emufleet_session_device.call("save_snapshot", name="pytest-clean")
    yield
    emufleet_session_device.call("delete_snapshot", name="pytest-clean")


def test_the_device_is_ready(emufleet_device: Device) -> None:
    assert emufleet_device.status == "running"
    assert emufleet_device.shell("getprop sys.boot_completed").strip() == "1"


def test_an_app_opens(emufleet_device: Device) -> None:
    # A new device opens its own setup screen first, which can take the place of the app.
    for _ in range(20):
        emufleet_device.launch("com.android.settings")
        time.sleep(1)
        if "com.android.settings" in emufleet_device.shell("dumpsys activity activities | grep ResumedActivity"):
            break
    else:
        pytest.fail("Settings did not open")
    emufleet_device.press("HOME")


@pytest.mark.emufleet_checkpoint("pytest-clean")
def test_leaves_a_file(emufleet_device: Device) -> None:
    emufleet_device.shell(f"echo hello > {NOTE}")


@pytest.mark.emufleet_checkpoint("pytest-clean")
def test_the_file_is_gone(emufleet_device: Device) -> None:
    assert "note.txt" not in emufleet_device.shell("ls /data/local/tmp")


@pytest.mark.skipif(sys.platform != "linux", reason="finds the process with ss")
def test_a_crash_of_the_emulator_is_repaired(emufleet_device: Device) -> None:
    port = emufleet_device.call("get_device")["port"]
    listeners = subprocess.run(["ss", "-ltnpH", f"sport = :{port}"], capture_output=True, text=True, check=True)
    process = re.search(r"pid=(\d+)", listeners.stdout)
    assert process, listeners.stdout
    os.kill(int(process[1]), signal.SIGKILL)
    emufleet_device.load_checkpoint("pytest-clean", headless=True)
    assert emufleet_device.shell("getprop sys.boot_completed").strip() == "1"


def test_screen_and_log(emufleet_device: Device) -> None:
    assert emufleet_device.screenshot().startswith(b"\x89PNG")
    assert emufleet_device.log(50)


def test_adb_finds_the_device(emufleet: EmuFleet, emufleet_device: Device) -> None:
    adb = emufleet.sdk / "platform-tools" / "adb"
    state = subprocess.run(
        [adb, "get-state"], env=os.environ | emufleet_device.adb_env, capture_output=True, text=True, check=True
    )
    assert state.stdout.strip() == "device"
