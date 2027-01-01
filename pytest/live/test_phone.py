"""Runs against a real EmuFleet: `uv run pytest live --emufleet-app <app.apk>`.

The app is PriceGrab from F-Droid (com.mablanco.pricegrab). `adb` has to be in `ANDROID_HOME` or on the PATH.
"""

from __future__ import annotations

import os
import subprocess

import pytest

from pytest_emufleet import App, EmuFleet, Phone

FIELD = "class=EditText"


def test_an_app_opens_on_the_phone(emufleet_app: App, emufleet_phone: Phone) -> None:
    assert emufleet_app.is_open
    assert [app.id for app in emufleet_phone.apps()] == [emufleet_app.id]
    emufleet_app.type_text("2.50", FIELD)
    assert emufleet_app.wait_for("text=2.50")["editable"] is True
    assert emufleet_app.find("text=Nowhere") == []


def test_screen_log_and_shell(emufleet_app: App) -> None:
    assert emufleet_app.screenshot().startswith(b"\x89PNG")
    assert emufleet_app.log(50)
    assert emufleet_app.package in emufleet_app.shell("pm list packages")


def test_place_battery_and_network(emufleet_app: App, emufleet_phone: Phone) -> None:
    emufleet_phone.set_place(48.14, 11.58)
    emufleet_phone.set_battery(5, charging=True)
    emufleet_phone.set_network("none")
    values = emufleet_phone.values("place", "battery", "network")
    assert (values["place"]["latitude"], values["place"]["longitude"]) == (48.14, 11.58)
    assert (values["battery"]["percent"], values["battery"]["status"]) == (5, "charging")
    assert values["network"]["kind"] == "none"


def test_the_next_test_has_the_own_values(emufleet_phone: Phone) -> None:
    assert emufleet_phone.call("get_phone", groups=[])["changed"] == []
    assert emufleet_phone.values("network")["network"]["kind"] == "wifi"


@pytest.mark.emufleet_phone("samsung-galaxy-s24", country="DE")
def test_another_phone(emufleet_app: App, emufleet_phone: Phone) -> None:
    device = emufleet_phone.values("identity", "region")
    assert (device["identity"]["brand"], device["identity"]["model"]) == ("samsung", "SM-S921B")
    assert device["region"]["locale"] == "de-DE"
    assert emufleet_app.is_open


def test_a_phone_of_the_user_stays_as_it_was(emufleet: EmuFleet) -> None:
    phone = emufleet.new_phone("xiaomi-14", name="Mine", country="FR")
    try:
        phone.change(
            battery={"percent": 33}, network={"wifi": {"ssid": "Cafe"}}, files=[{"path": "/sdcard/a.txt", "text": "a"}]
        )
        before = phone.call("get_phone")
        with phone.restored():
            phone.set_battery(5)
            phone.change(files=[], network={"kind": "none", "wifi": {"ssid": "Other"}})
            phone.call("move_phone", points=[[48.1, 11.5], [48.2, 11.6]])
            assert phone.call("get_phone") != before
        after = phone.call("get_phone")
        assert after["device"] == before["device"]
        assert after["changed"] == before["changed"]
    finally:
        phone.remove()
    assert "Mine" not in [one.name for one in emufleet.phones()]


def test_adb_finds_the_app(emufleet_app: App) -> None:
    serial = emufleet_app.appium_capabilities["appium:udid"]
    environment = os.environ | emufleet_app.adb_env
    packages = subprocess.run(
        ["adb", "shell", "pm", "list", "packages"], env=environment, capture_output=True, text=True, check=True
    )
    assert emufleet_app.package in packages.stdout
    subprocess.run(["adb", "disconnect", serial], check=True, capture_output=True)
