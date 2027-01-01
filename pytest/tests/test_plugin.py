from __future__ import annotations

from pathlib import Path

import pytest

from pytest_emufleet import EmuFleet, EmuFleetError
from pytest_emufleet.client import undo

from .conftest import FakeEmuFleet


def phones(app: FakeEmuFleet) -> list[str]:
    return [phone["name"] for phone in app.phones]


def made(app: FakeEmuFleet) -> list[str]:
    return [arguments["model_id"] for tool, arguments in app.calls if tool == "create_phone"]


def test_the_tests_share_a_new_phone(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.path.joinpath("notes.apk").touch()
    pytester.makeini("[pytest]\nemufleet_app = notes.apk")
    pytester.makepyfile(
        """
        def test_a(emufleet_app): emufleet_app.tap("text=Save")
        def test_b(emufleet_app): assert emufleet_app.is_open
        """
    )
    pytester.runpytest_inprocess().assert_outcomes(passed=2)
    assert made(app) == ["google-pixel-8"]
    added = [arguments["paths"] for tool, arguments in app.calls if tool == "add_computer_app"]
    assert added[0] == [str(pytester.path / "notes.apk")], "a path in the settings begins at the project"
    assert app.tools().count("close_computer_app") == 2, "each test begins with a new start of the app"
    assert phones(app) == ["Test"], "the phone of the run is removed"


def test_each_test_gets_a_new_phone(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.makepyfile(
        """
        import pytest
        def test_a(emufleet_phone): ...
        def test_b(emufleet_phone): ...
        @pytest.mark.emufleet_phone("samsung-galaxy-s24", country="FR")
        def test_c(emufleet_phone): assert emufleet_phone.call("get_phone")["country"] == "FR"
        """
    )
    result = pytester.runpytest_inprocess("--strict-markers", "--emufleet-fresh-phones")
    result.assert_outcomes(passed=3)
    assert made(app) == ["google-pixel-8", "google-pixel-8", "samsung-galaxy-s24"]
    assert phones(app) == ["Test"]


def test_a_phone_of_the_user_stays_as_it_was(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    app.phones[0]["device"]["battery"]["percent"] = 55
    app.phones[0]["changed"] = ["battery.percent"]
    pytester.makepyfile(
        """
        def test_a(emufleet_app, emufleet_phone):
            emufleet_phone.set_battery(5, charging=True)
            emufleet_phone.set_network("none")
            assert emufleet_phone.values("network")["network"] == {"kind": "none"}
        def test_b(emufleet_phone):
            values = emufleet_phone.values()
            assert values["battery"] == {"percent": 55, "status": "discharging"}
            assert values["network"] == {"kind": "wifi"}
        """
    )
    app.apps[0]["state"] = "running"
    pytester.runpytest_inprocess("--emufleet-phone=Test", "--emufleet-app=Notes").assert_outcomes(passed=2)
    assert app.phones[0]["changed"] == ["battery.percent"]
    assert app.apps[0]["state"] == "running", "an app that was open stays open"
    assert not {"create_phone", "remove_phone"} & set(app.tools())


def test_a_copy_of_a_phone_for_each_test(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.makepyfile("def test_a(emufleet_app, emufleet_phone): assert emufleet_phone.name == 'Test 2'")
    options = ("--emufleet-phone=Test", "--emufleet-fresh-phones", "--emufleet-app=Notes")
    pytester.runpytest_inprocess(*options).assert_outcomes(passed=1)
    assert phones(app) == ["Test"]


def test_a_failure_keeps_the_log_and_a_screenshot(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.makepyfile("def test_it(emufleet_app): assert False")
    result = pytester.runpytest_inprocess("--emufleet-app=Notes", "--emufleet-artifacts=out")
    result.assert_outcomes(failed=1)
    result.stdout.fnmatch_lines(["*Log of Notes*", "*E/App: it broke"])
    kept = {path.suffix: path.read_bytes() for path in (pytester.path / "out").iterdir()}
    assert kept[".png"] == b"\x89PNG"
    assert kept[".log"].endswith(b"E/App: it broke")


def test_a_crash_shows_its_reason(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.makepyfile("def test_it(emufleet_app):\n    emufleet_app.tap('text=crash')\n    assert False")
    result = pytester.runpytest_inprocess("--emufleet-app=Notes")
    result.stdout.fnmatch_lines(["*Notes is not open*", "Notes has crashed.", "java.lang.Error: it broke"])


def test_a_wrong_setting_names_the_right_ones(app: FakeEmuFleet, pytester: pytest.Pytester) -> None:
    pytester.makepyfile("def test_it(emufleet_app): ...")
    result = pytester.runpytest_inprocess()
    result.stdout.fnmatch_lines(["*Choose the app with --emufleet-app*Its apps: Notes.*"])
    result = pytester.runpytest_inprocess("--emufleet-app=Mail")
    result.stdout.fnmatch_lines(["*EmuFleet has no app with the name Mail*"])
    result = pytester.runpytest_inprocess("--emufleet-phone=Nokia")
    result.stdout.fnmatch_lines(["*no phone or model Nokia. Phones: Test. Models: google-pixel-8, *"])
    assert phones(app) == ["Test"]


def test_adb_connects_to_the_app(app: FakeEmuFleet, adb: Path) -> None:
    notes = EmuFleet().phone("Test").add_app("Notes")
    assert notes.open() is True
    assert notes.appium_capabilities == {"platformName": "Android", "appium:udid": "127.0.0.1:47500"}
    assert notes.adb_env == {"ANDROID_SERIAL": "127.0.0.1:47500"}
    assert adb.read_text() == "connect 127.0.0.1:47500\n" * 2
    assert app.tools().count("close_computer_app") == 1, "the app starts again only the first time"


def test_a_shell_command_that_fails_raises(app: FakeEmuFleet) -> None:
    notes = EmuFleet().phone("Test").add_app("Notes")
    notes.open()
    assert notes.shell("true") == "no"
    with pytest.raises(EmuFleetError, match="'false' ended with code 1: no"):
        notes.shell("false")


def test_the_message_says_what_to_do(app: FakeEmuFleet, tmp_path: Path) -> None:
    with pytest.raises(EmuFleetError, match=r"emufleet\.com/download"):
        EmuFleet(tmp_path)
    with pytest.raises(EmuFleetError, match=r"needs EmuFleet 0\.4\.0 or later"):
        EmuFleet().tool("list_tablets")
    with pytest.raises(EmuFleetError, match="No phone has the id or name"):
        EmuFleet().phone("Nokia")


def test_undo_writes_only_what_a_person_had_changed() -> None:
    device = {"network": {"kind": "wifi", "wifi": {"ssid": "Cafe", "rssi_dbm": -50}}, "files": [{"path": "/a"}]}
    changed = ["network.wifi.ssid", "files", "battery.percent"]
    assert undo(device, changed, ["network", "files"]) == [
        {"network": None, "files": None},
        {"network": {"wifi": {"ssid": "Cafe"}}, "files": [{"path": "/a"}]},
    ]
    assert undo(device, [], ["network"]) == [{"network": None}]
