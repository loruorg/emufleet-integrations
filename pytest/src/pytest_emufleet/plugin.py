"""Fixtures, options and failure reports."""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from .client import Device, EmuFleet, EmuFleetError

LOG_LINES = 200
_used = pytest.StashKey[Device]()


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("emufleet", "Android emulators in EmuFleet")
    for name, text in (
        ("device", "name or id of the device in EmuFleet that the tests use"),
        ("checkpoint", "checkpoint that is loaded before each test, for a clean device"),
        ("artifacts", "folder for a screenshot and the log of each failed test"),
    ):
        group.addoption(f"--emufleet-{name}", default=None, help=text)
        parser.addini(f"emufleet_{name}", text, default="")
    group.addoption("--emufleet-headless", action="store_true", default=None, help="start the device without a window")
    parser.addini("emufleet_headless", "start the device without a window", type="bool", default=False)


def _setting(config: pytest.Config, name: str) -> Any:
    option = config.getoption(f"emufleet_{name}")
    return config.getini(f"emufleet_{name}") if option is None else option


@pytest.fixture(scope="session")
def emufleet() -> EmuFleet:
    """The running EmuFleet app."""
    try:
        return EmuFleet()
    except EmuFleetError as error:
        pytest.fail(str(error), pytrace=False)


@pytest.fixture(scope="session")
def emufleet_session_device(emufleet: EmuFleet, request: pytest.FixtureRequest) -> Iterator[Device]:
    """The device of the test run. It is started when it is off, and then stopped at the end."""
    name = _setting(request.config, "device")
    try:
        if not name:
            names = ", ".join(device.name for device in emufleet.devices()) or "none, create one in EmuFleet"
            pytest.fail(f"Choose a device with --emufleet-device or emufleet_device. Devices: {names}.", pytrace=False)
        device = emufleet.device(name)
        started = device.boot(headless=_setting(request.config, "headless"))
    except EmuFleetError as error:
        pytest.fail(str(error), pytrace=False)
    yield device
    if started:
        device.stop()


@pytest.fixture
def emufleet_device(emufleet_session_device: Device, request: pytest.FixtureRequest) -> Device:
    """A running device. With a checkpoint, each test starts from the same state."""
    marker = request.node.get_closest_marker("emufleet_checkpoint")
    checkpoint = marker.args[0] if marker else _setting(request.config, "checkpoint")
    if checkpoint:
        emufleet_session_device.load_checkpoint(checkpoint, headless=_setting(request.config, "headless"))
    request.node.stash[_used] = emufleet_session_device
    return emufleet_session_device


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "emufleet_checkpoint(name): load this checkpoint of the device before the test")


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[None]) -> Iterator[None]:
    report: pytest.TestReport = yield  # type: ignore[assignment]
    device = item.stash.get(_used, None)
    if report.when == "call" and report.failed and device:
        _add_evidence(report, device, _setting(item.config, "artifacts"))
    return report  # type: ignore[return-value]


def _add_evidence(report: pytest.TestReport, device: Device, folder: str) -> None:
    """Never hides the failure of the test: a device that does not answer is only a note in the report."""
    try:
        log = device.log(LOG_LINES)
        report.sections.append((f"Log of {device.name}, last {LOG_LINES} lines", log))
        if folder:
            stem = Path(folder) / re.sub(r"[^\w.-]+", "_", report.nodeid)
            stem.parent.mkdir(parents=True, exist_ok=True)
            Path(f"{stem}.log").write_text(log, encoding="utf-8")
            Path(f"{stem}.png").write_bytes(device.screenshot())
            report.sections.append(("EmuFleet artifacts", f"{stem}.png\n{stem}.log"))
    except (EmuFleetError, OSError) as error:
        report.sections.append(("EmuFleet", f"No log or screenshot of the device: {error}"))
