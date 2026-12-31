from __future__ import annotations

from pathlib import Path

import pytest

from pytest_emufleet import EmuFleet, EmuFleetError

from .conftest import FakeApp

USES_DEVICE = "def test_it(emufleet_device): assert emufleet_device.serial == 'emulator-5554'"


def test_the_device_is_started_and_stopped_once(app: FakeApp, pytester: pytest.Pytester) -> None:
    pytester.makepyfile(
        f"{USES_DEVICE}\ndef test_again(emufleet_device): assert emufleet_device.shell('true') == 'ok\\n'"
    )
    pytester.runpytest_inprocess("--emufleet-device=Pixel 8", "--emufleet-headless").assert_outcomes(passed=2)
    assert [a for tool, a in app.calls if tool == "start_device"] == [{"device_id": "d1", "headless": True}]
    assert app.tools().count("stop_device") == 1


def test_a_device_that_runs_stays_on(app: FakeApp, pytester: pytest.Pytester) -> None:
    app.device.update(status="running", port=5554)
    pytester.makeini("[pytest]\nemufleet_device = d1")
    pytester.makepyfile(USES_DEVICE)
    pytester.runpytest_inprocess().assert_outcomes(passed=1)
    assert not {"start_device", "stop_device"} & set(app.tools())


def test_each_test_starts_from_its_checkpoint(app: FakeApp, pytester: pytest.Pytester) -> None:
    pytester.makepyfile(
        f"import pytest\n{USES_DEVICE}\n@pytest.mark.emufleet_checkpoint('signed-in')\ndef test_b(emufleet_device): ..."
    )
    result = pytester.runpytest_inprocess("--strict-markers", "--emufleet-device=d1", "--emufleet-checkpoint=clean")
    result.assert_outcomes(passed=2)
    assert [a["name"] for tool, a in app.calls if tool == "load_snapshot"] == ["clean", "signed-in"]
    assert app.tools().count("shell") == 4, "each load waits until the device answers again"


def test_a_failure_keeps_the_log_and_a_screenshot(app: FakeApp, pytester: pytest.Pytester) -> None:
    pytester.makepyfile("def test_it(emufleet_device): assert False")
    result = pytester.runpytest_inprocess("--emufleet-device=d1", "--emufleet-artifacts=out")
    result.assert_outcomes(failed=1)
    result.stdout.fnmatch_lines(["*Log of Pixel 8*", "E/App: it broke"])
    kept = {path.suffix: path.read_bytes() for path in (pytester.path / "out").iterdir()}
    assert kept == {".log": b"E/App: it broke", ".png": b"\x89PNG"}


def test_the_message_names_the_devices(app: FakeApp, pytester: pytest.Pytester) -> None:
    pytester.makepyfile(USES_DEVICE)
    result = pytester.runpytest_inprocess()
    result.assert_outcomes(errors=1)
    result.stdout.fnmatch_lines(["*Choose a device with --emufleet-device*Devices: Pixel 8.*"])


def test_the_message_says_what_to_do_without_the_app(tmp_path: Path) -> None:
    with pytest.raises(EmuFleetError, match=r"emufleet\.com/download"):
        EmuFleet(tmp_path)


def test_a_shell_command_that_fails_raises(app: FakeApp) -> None:
    device = EmuFleet().device("Pixel 8")
    with pytest.raises(EmuFleetError, match="'false' ended with code 1: no"):
        device.shell("false")


def test_an_emulator_that_ends_during_a_load_is_restarted(app: FakeApp) -> None:
    app.device.update(status="running", port=5554)
    app.crashes = 2
    device = EmuFleet().device("d1")
    device.load_checkpoint("clean", headless=True)
    assert device.status == "running"
    assert app.tools().count("load_snapshot") == 3
    assert ("start_device", {"device_id": "d1", "headless": True}) in app.calls


def test_an_unknown_checkpoint_is_an_error_at_once(app: FakeApp) -> None:
    app.device.update(status="running", port=5554)
    with pytest.raises(EmuFleetError, match="no checkpoint with that name"):
        EmuFleet().device("d1").load_checkpoint("unknown")
    assert "stop_device" not in app.tools()
