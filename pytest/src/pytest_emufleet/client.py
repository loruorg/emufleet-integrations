"""The local API of the EmuFleet app: https://github.com/loruorg/emufleet/blob/main/docs/api.md"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

_DEFAULT_PORT = 47321
_CALL_TIMEOUT = 300
_ADB_TIMEOUT = 20
_ADB_TRIES = 3
_ADB_PAUSE = 0.5
_APP_FILES = (".apk", ".apks", ".xapk", ".apkm")
_APP_OFF = "EmuFleet is not running, or its local API is off. Open EmuFleet and turn on the local API in Connect."
_NOT_SET_UP = (
    "EmuFleet has no API token on this computer. Install EmuFleet from https://emufleet.com/download, "
    "open it, and turn on the local API in Connect."
)
_TOO_OLD = "This needs EmuFleet 0.4.0 or later. Update EmuFleet, or get it from https://emufleet.com/download."
_NO_ADB = "There is no adb. Install the platform-tools of the Android SDK, and set ANDROID_HOME or put adb on the PATH."

# The API is on this computer, so a proxy from the environment must not get the requests.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class EmuFleetError(Exception):
    """A call that EmuFleet refused or could not finish. `kind` is the kind that the API gives."""

    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


def data_dir() -> Path:
    """The folder where EmuFleet keeps its token, settings, phones and apps."""
    if custom := os.environ.get("EMUFLEET_DATA_DIR"):
        return Path(custom)
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "emufleet"
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA")
        return (Path(local) if local else Path.home() / "AppData" / "Local") / "com.emufleet.desktop"
    share = os.environ.get("XDG_DATA_HOME")
    return (Path(share) if share else Path.home() / ".local" / "share") / "emufleet"


class EmuFleet:
    """The running EmuFleet app. Making one fails when the app is off."""

    def __init__(self, folder: Path | None = None) -> None:
        folder = folder or data_dir()
        try:
            self._token = (folder / "api-token").read_text(encoding="utf-8").strip()
        except OSError:
            raise EmuFleetError("not_set_up", _NOT_SET_UP) from None
        try:
            config = json.loads((folder / "config.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            config = {}  # The app writes the file at the first change of a setting.
        self.port: int = (config.get("api") or {}).get("port") or _DEFAULT_PORT
        self._prove()

    def _request(
        self, path: str, body: dict[str, Any] | None = None, *, token: bool = True, timeout: float = _CALL_TIMEOUT
    ) -> Any:
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}")
        if token:
            request.add_header("Authorization", f"Bearer {self._token}")
        if body is not None:
            request.add_header("Content-Type", "application/json")
            request.data = json.dumps(body).encode()
        try:
            with _opener.open(request, timeout=timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise self._refusal(error) from None
        except TimeoutError:
            raise EmuFleetError("timeout", f"EmuFleet did not answer in {timeout:.0f} seconds.") from None
        except (OSError, ValueError):
            raise EmuFleetError("off", _APP_OFF) from None

    @staticmethod
    def _refusal(error: urllib.error.HTTPError) -> EmuFleetError:
        try:
            detail = json.load(error)["error"]
            if detail["message"].startswith("Unknown tool"):
                return EmuFleetError("old", _TOO_OLD)
            return EmuFleetError(detail["kind"], detail["message"])
        except (ValueError, KeyError, TypeError):
            return EmuFleetError("failed", f"EmuFleet answered {error.code}.")

    def _prove(self) -> None:
        """The server proves that it holds the token before it gets the token."""
        nonce = secrets.token_hex(32)
        answer = self._request(f"/v1/proof?nonce={nonce}", token=False)
        expected = hashlib.sha256(f"emufleet-proof\0{nonce}\0{self._token}".encode()).hexdigest()
        if not hmac.compare_digest(str(answer.get("proof", "")), expected):
            raise EmuFleetError(
                "untrusted",
                f"The program on port {self.port} is not this EmuFleet. "
                "Close it, or choose another port in EmuFleet under Connect.",
            )

    def tool(self, name: str, /, **arguments: Any) -> Any:
        """Run one tool of the API, for example `tool("check_route", route_id="...")`."""
        return self._request(f"/v1/tools/{name}", arguments)

    def phones(self) -> list[Phone]:
        return [Phone(self, record["id"], record["name"]) for record in self.tool("list_phones")["phones"]]

    def phone(self, key: str) -> Phone:
        """`key` is the id or the name of a phone."""
        record = self.tool("get_phone", phone_id=key, groups=[])
        return Phone(self, record["id"], record["name"])

    def new_phone(self, model: str, *, name: str | None = None, country: str | None = None) -> Phone:
        """Make a phone of a model, such as `google-pixel-8`. `list_phone_models` has them all.

        Without a country, it is in the country of this computer.
        """
        wanted = {"model_id": model, "name": name, "country": country}
        record = self.tool("create_phone", **{key: value for key, value in wanted.items() if value is not None})
        return Phone(self, record["id"], record["name"])

    def apps(self) -> list[App]:
        """Every app. The same app on two phones is two entries."""
        return [App._of(self, record) for record in self.tool("list_computer_apps")["apps"]]


@dataclass(frozen=True)
class Phone:
    """One phone. Its apps read every value of a device from it."""

    fleet: EmuFleet
    id: str
    name: str

    def call(self, tool: str, /, **arguments: Any) -> Any:
        """Run any tool of the API on this phone."""
        return self.fleet.tool(tool, phone_id=self.id, **arguments)

    def apps(self) -> list[App]:
        return [app for app in self.fleet.apps() if app.phone_id == self.id]

    def add_app(self, app: str | os.PathLike[str]) -> App:
        """Put an app on this phone: an APK, APKS, XAPK or APKM file, or an app of EmuFleet by its name or package."""
        if str(app).lower().endswith(_APP_FILES):
            return App._of(self.fleet, self.call("add_computer_app", paths=[str(Path(app).resolve())])["app"])
        fitting = [one for one in self.fleet.apps() if str(app) in (one.id, one.package) or one.name == str(app)]
        if not fitting:
            raise EmuFleetError("not_found", f"EmuFleet has no app with the name {app}. Give the path of its APK.")
        here = [one for one in fitting if one.phone_id == self.id]
        if here:
            return here[0]
        return App._of(self.fleet, self.call("duplicate_computer_app", app_id=fitting[0].id))

    def values(self, *groups: str) -> dict[str, Any]:
        """What apps read, by group: `phone.values("battery")["battery"]["percent"]`. Without a group: everything."""
        return dict(self._read(*groups)["device"])

    def _read(self, *groups: str) -> dict[str, Any]:
        answer: dict[str, Any] = self.call("get_phone", **({"groups": list(groups)} if groups else {}))
        return answer

    def change(self, **groups: Any) -> None:
        """Change values by group, such as `phone.change(region={"locale": "de-DE"})`.

        `None` brings the own value of the phone back. Open apps see most changes at once. Another model or screen waits
        for the next start of an app.
        """
        self.call("update_phone", device=groups)

    def set_place(self, latitude: float, longitude: float) -> None:
        self.change(place={"latitude": latitude, "longitude": longitude})

    def set_battery(self, percent: int, *, charging: bool | None = None) -> None:
        battery: dict[str, Any] = {"percent": percent}
        if charging is not None:
            battery["status"] = "charging" if charging else "discharging"
            battery["plugged"] = "ac" if charging else "none"
        self.change(battery=battery)

    def set_network(self, kind: Literal["wifi", "mobile", "none"]) -> None:
        """`none` takes the apps offline."""
        self.change(network={"kind": kind})

    @contextmanager
    def restored(self) -> Iterator[None]:
        """Bring the values back at the end that were changed inside of the block."""
        before = self._read()
        try:
            yield
        finally:
            now = self._read()["device"]
            groups = [group for group, value in before["device"].items() if now[group] != value]
            if groups:
                for device in undo(before["device"], before["changed"], groups):
                    self.change(**device)

    def remove(self) -> None:
        """Remove the phone with its apps and their data."""
        self.call("remove_phone")


def undo(device: dict[str, Any], changed: list[str], groups: list[str]) -> list[dict[str, Any]]:
    """The changes, one after the other, that bring groups of a phone back to what they were.

    `None` gives the phone its own value back, so only what a person had changed (`changed`, a list of paths such as
    `battery.percent`) is written again.
    """
    old: dict[str, Any] = {}
    for path in (text.split(".") for text in changed):
        if path[0] in groups:
            source, target = device, old
            for name in path[:-1]:
                source, target = source[name], target.setdefault(name, {})
            target[path[-1]] = source[path[-1]]
    own: dict[str, Any] = dict.fromkeys(groups)
    return [own, old] if old else [own]


@dataclass(frozen=True)
class App:
    """One app on one phone.

    A selector names a part of the screen: `text=Save`, `text~=save`, `id=save`, `desc=Back`, `hint=Search`. All of them
    are on https://bareapk.com/docs/control.
    """

    fleet: EmuFleet
    id: str
    name: str
    package: str
    phone_id: str

    @classmethod
    def _of(cls, fleet: EmuFleet, record: dict[str, Any]) -> App:
        return cls(fleet, record["id"], record["name"], record["package"], record["phoneId"])

    def call(self, tool: str, /, **arguments: Any) -> Any:
        """Run any tool of the API on this app."""
        return self.fleet.tool(tool, app_id=self.id, **arguments)

    def act(self, action: str, /, **arguments: Any) -> Any:
        """Do any action in the open app, such as `app.act("swipe", **{"from": [200, 900], "to": [200, 300]})`."""
        return self.call("control_computer_app", action=action, arguments=arguments)

    def record(self) -> dict[str, Any]:
        """The entry of the app in EmuFleet: its state, its version, and why it ended by itself."""
        records = self.fleet.tool("list_computer_apps")["apps"]
        found: dict[str, Any] | None = next((one for one in records if one["id"] == self.id), None)
        if found is None:
            raise EmuFleetError("not_found", f"{self.name} is not in EmuFleet any more.")
        return found

    @property
    def is_open(self) -> bool:
        return bool(self.record()["state"] == "running")

    def open(self) -> bool:
        """Open the app and wait until it is on the screen. True when it was closed before."""
        record = self.record()
        if record["needsRestart"]:
            self.close()
        self.call("open_computer_app")
        return bool(record["state"] != "running")

    def close(self) -> None:
        self.call("close_computer_app")

    def tap(self, selector: str) -> None:
        """Wait up to 5 seconds for the view, and tap it."""
        self.act("tap", selector=selector)

    def type_text(self, text: str, selector: str | None = None) -> None:
        """Type into the field of the selector, or into the one that has the focus."""
        self.act("type_text", text=text, **({"selector": selector} if selector else {}))

    def press(self, key: str) -> None:
        """Press a key: `back`, `home`, `enter`, a letter or a digit."""
        self.act("press_key", key=key)

    def wait_for(self, selector: str, *, timeout: float = 10) -> dict[str, Any]:
        """The view, such as its `text` and its `bounds`. Fails when it is not on the screen in time."""
        return dict(self.act("wait_for", selector=selector, timeout_ms=int(timeout * 1000)))

    def find(self, selector: str) -> list[dict[str, Any]]:
        """Every view on the screen now that fits."""
        return list(self.act("find", selector=selector))

    def open_url(self, url: str) -> None:
        """Open a link or a deep link in the app."""
        self.act("open_url", url=url)

    def shell(self, command: str) -> str:
        """The output of a command in the shell of the phone. Fails when the command does."""
        answer = self.act("shell", command=command)
        if answer["code"]:
            raise EmuFleetError("shell", f"{command!r} ended with code {answer['code']}: {answer['output'].strip()}")
        return str(answer["output"])

    def screenshot(self) -> bytes:
        """The screen as PNG."""
        return base64.b64decode(self.call("screenshot_computer_app")["image_base64"])

    def log(self, lines: int = 500, *, level: str = "debug") -> str:
        """The last lines of the log of the app."""
        return "\n".join(
            f"{datetime.fromtimestamp(line['time_ms'] / 1000):%H:%M:%S.%f} "
            f"{line['level'][0].upper()}/{line['tag']}: {line['message']}"
            for line in self.act("logs", level=level, limit=lines)
        )

    def connect_adb(self) -> str:
        """Connect adb to the app, and give its serial, such as `127.0.0.1:47500`.

        The first time, an app that is open starts again for this. Its data stays.
        """
        adb = _adb()
        record = self.call("update_computer_app", adb=True)
        if record["needsRestart"]:
            self.close()
        address = str(self.call("open_computer_app")["adbAddress"])
        # The first call starts the server of adb. When two test processes do that at the same time, one of them fails,
        # and its next try finds the server of the other.
        for _ in range(_ADB_TRIES):
            answer = subprocess.run([adb, "connect", address], capture_output=True, text=True, timeout=_ADB_TIMEOUT)
            if answer.returncode == 0:
                break
            time.sleep(_ADB_PAUSE)
        if "connected to" not in answer.stdout:
            raise EmuFleetError("adb", f"adb could not connect to {address}: {(answer.stdout + answer.stderr).strip()}")
        return address

    @property
    def adb_env(self) -> dict[str, str]:
        """Environment for a tool that uses adb, such as `subprocess.run([...], env=os.environ | app.adb_env)`."""
        return {"ANDROID_SERIAL": self.connect_adb()}

    @property
    def appium_capabilities(self) -> dict[str, Any]:
        """Capabilities that point the UiAutomator2 driver of Appium at this app."""
        return {"platformName": "Android", "appium:udid": self.connect_adb()}


def _adb() -> str:
    for variable in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        if folder := os.environ.get(variable):
            adb = Path(folder) / "platform-tools" / ("adb.exe" if sys.platform == "win32" else "adb")
            if adb.exists():
                return str(adb)
    if adb_on_path := shutil.which("adb"):
        return adb_on_path
    raise EmuFleetError("adb", _NO_ADB)
