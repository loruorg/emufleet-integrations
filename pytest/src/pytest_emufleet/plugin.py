"""Fixtures, options and failure reports."""

from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest

from .client import App, EmuFleet, EmuFleetError, Phone

LOG_LINES = 200
DEFAULT_MODEL = "google-pixel-8"
PHONE_NAME = "pytest"
"""How EmuFleet shows a phone that a test run made."""

_used = pytest.StashKey[App]()


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("emufleet", "Android apps on phones in EmuFleet")
    for name, text, default in (
        ("app", "app under test: the path of an APK, or the name of an app in EmuFleet", ""),
        ("phone", "phone of the tests: a model for a new one, or the name of a phone in EmuFleet", DEFAULT_MODEL),
        ("artifacts", "folder for a screenshot and the log of each failed test", ""),
    ):
        group.addoption(f"--emufleet-{name}", default=None, help=text)
        parser.addini(f"emufleet_{name}", text, default=default)
    fresh = "give each test a new phone"
    group.addoption("--emufleet-fresh-phones", action="store_true", default=None, help=fresh)
    parser.addini("emufleet_fresh_phones", fresh, type="bool", default=False)


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line(
        "markers", "emufleet_phone(phone, country=None): run the test on this model or phone in EmuFleet"
    )


def _setting(config: pytest.Config, name: str) -> Any:
    option = config.getoption(f"emufleet_{name}")
    return config.getini(f"emufleet_{name}") if option is None else option


def _app_setting(config: pytest.Config) -> str:
    """A path on the command line begins at the folder of the command, one in the settings at the project."""
    name = str(_setting(config, "app"))
    folder = config.rootpath if config.getoption("emufleet_app") is None else config.invocation_params.dir
    return str(folder / name) if (folder / name).is_file() else name


@pytest.fixture(scope="session")
def emufleet() -> EmuFleet:
    """The running EmuFleet app."""
    try:
        return EmuFleet()
    except EmuFleetError as error:
        pytest.fail(str(error), pytrace=False)


@contextmanager
def _choose(fleet: EmuFleet, key: str, *, country: str | None = None, fresh: bool = False) -> Iterator[Phone]:
    """A phone by its name, or a new one of a model, which is removed at the end."""
    phones = fleet.phones()
    named = [phone for phone in phones if key in (phone.id, phone.name)]
    if named and country:
        raise EmuFleetError("invalid", f"A country is for a new phone, and {key} is a phone in EmuFleet. Name a model.")
    if named and not fresh:
        yield named[0]
        return
    if named:
        copy = named[0].call("duplicate_phone")
        phone = Phone(fleet, copy["id"], copy["name"])
    else:
        models = [model["id"] for model in fleet.tool("list_phone_models")["models"]]
        if key not in models:
            names = ", ".join(phone.name for phone in phones)
            raise EmuFleetError(
                "not_found", f"EmuFleet has no phone or model {key}. Phones: {names}. Models: {', '.join(models)}."
            )
        phone = fleet.new_phone(key, name=PHONE_NAME, country=country)
    try:
        yield phone
    finally:
        phone.remove()


@pytest.fixture(scope="session")
def emufleet_session_phone(emufleet: EmuFleet, request: pytest.FixtureRequest) -> Iterator[Phone]:
    """The phone that the tests share."""
    with _explained(), _choose(emufleet, _setting(request.config, "phone")) as phone:
        yield phone


@pytest.fixture
def emufleet_phone(emufleet: EmuFleet, request: pytest.FixtureRequest) -> Iterator[Phone]:
    """The phone of the test. What a test changes does not reach the next one."""
    marker = request.node.get_closest_marker("emufleet_phone")
    fresh = bool(_setting(request.config, "fresh_phones"))
    if marker is None and not fresh:
        phone: Phone = request.getfixturevalue("emufleet_session_phone")
        with phone.restored():
            yield phone
        return
    key, country = _wanted(*marker.args, **marker.kwargs) if marker else _wanted(_setting(request.config, "phone"))
    with _explained(), _choose(emufleet, key, country=country, fresh=fresh) as phone, phone.restored():
        yield phone


def _wanted(phone: str, country: str | None = None) -> tuple[str, str | None]:
    """The arguments of the marker, so that a wrong one is an error."""
    return phone, country


@pytest.fixture
def emufleet_app(emufleet_phone: Phone, request: pytest.FixtureRequest) -> Iterator[App]:
    """The app under test, open on `emufleet_phone`. It is closed after the test, and its data stays on the phone."""
    with _explained():
        name = _app_setting(request.config)
        if not name:
            names = ", ".join(sorted({app.name for app in emufleet_phone.fleet.apps()})) or "none"
            text = "Choose the app with --emufleet-app or emufleet_app: the path of an APK, or the name of an app"
            pytest.fail(f"{text} in EmuFleet. Its apps: {names}.", pytrace=False)
        app = emufleet_phone.add_app(name)
        started = app.open()
    request.node.stash[_used] = app
    yield app
    if started:
        app.close()


@contextmanager
def _explained() -> Iterator[None]:
    """Says what EmuFleet says, without the code of this plugin."""
    try:
        yield
    except EmuFleetError as error:
        pytest.fail(str(error), pytrace=False)


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[None]) -> Iterator[None]:
    report: pytest.TestReport = yield  # type: ignore[assignment]
    app = item.stash.get(_used, None)
    if report.when == "call" and report.failed and app:
        _add_evidence(report, app, _setting(item.config, "artifacts"))
    return report  # type: ignore[return-value]


def _add_evidence(report: pytest.TestReport, app: App, folder: str) -> None:
    """Never hides the failure of the test: an app that does not answer is only a note in the report."""
    try:
        record = app.record()
        if record["state"] != "running":
            failure = record["failure"] or {"message": "It was closed.", "detail": None}
            report.sections.append((f"{app.name} is not open", f"{failure['message']}\n{failure['detail'] or ''}"))
            return
        log = app.log(LOG_LINES)
        report.sections.append((f"Log of {app.name}, last {LOG_LINES} lines", log))
        if folder:
            stem = Path(folder) / re.sub(r"[^\w.-]+", "_", report.nodeid)
            stem.parent.mkdir(parents=True, exist_ok=True)
            Path(f"{stem}.log").write_text(log, encoding="utf-8")
            Path(f"{stem}.png").write_bytes(app.screenshot())
            report.sections.append(("EmuFleet artifacts", f"{stem}.png\n{stem}.log"))
    except (EmuFleetError, OSError) as error:
        report.sections.append(("EmuFleet", f"No log or screenshot of the app: {error}"))
