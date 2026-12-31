"""The local API of the EmuFleet app: https://github.com/loruorg/emufleet/blob/main/docs/api.md"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ADB_SERVER_PORT = 5137
"""EmuFleet runs its own adb server, so another tool's server cannot disturb its devices."""

_DEFAULT_PORT = 47321
_CALL_TIMEOUT = 300
_BOOT_POLL = 1.0
_LOAD_TIMEOUT = 120
_ANSWER_POLL = 0.5
_ANSWER_TIMEOUT = 15.0
"""A device answers about a second after a load."""
_APP_OFF = "EmuFleet is not running, or its local API is off. Open EmuFleet and turn on the local API in Connect."
_NOT_SET_UP = (
    "EmuFleet has no API token on this computer. Install EmuFleet from https://emufleet.com/download, "
    "open it, and turn on the local API in Connect."
)

# The API is on this computer, so a proxy from the environment must not get the requests.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class EmuFleetError(Exception):
    """A call that EmuFleet refused or could not finish. `kind` is the kind that the API gives."""

    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


def data_dir() -> Path:
    """The folder where EmuFleet keeps its token, settings, SDK and devices."""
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
        self.sdk = Path(config.get("sdk_path") or folder / "sdk")
        """The Android SDK that EmuFleet manages. `adb` is in its `platform-tools` folder."""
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
        """Run one tool of the API, for example `tool("battery", device_id="Pixel 10", level=5)`."""
        return self._request(f"/v1/tools/{name}", arguments)

    def devices(self) -> list[Device]:
        return [Device(self, record["id"], record["display_name"]) for record in self.tool("list_devices")]

    def device(self, key: str) -> Device:
        """`key` is the id or the name of a device."""
        record = self.tool("get_device", device_id=key)
        return Device(self, record["id"], record["display_name"])


@dataclass(frozen=True)
class Device:
    """One emulator. Points on the screen are fractions from 0 to 1, so they fit every screen size."""

    fleet: EmuFleet
    id: str
    name: str

    def call(self, tool: str, /, **arguments: Any) -> Any:
        """Run any tool of the API on this device."""
        return self.fleet.tool(tool, device_id=self.id, **arguments)

    @property
    def status(self) -> str:
        return str(self.call("get_device")["status"])

    @property
    def serial(self) -> str:
        """The adb serial, for example `emulator-5554`. The device must run."""
        return f"emulator-{self.call('get_device')['port']}"

    @property
    def adb_env(self) -> dict[str, str]:
        """Environment for a tool that uses adb, such as `subprocess.run([...], env=os.environ | device.adb_env)`."""
        return {
            "ANDROID_SERIAL": self.serial,
            "ANDROID_ADB_SERVER_PORT": str(ADB_SERVER_PORT),
            "ANDROID_HOME": str(self.fleet.sdk),
        }

    @property
    def appium_capabilities(self) -> dict[str, Any]:
        """Capabilities that point the UiAutomator2 or the Espresso driver of Appium at this device."""
        return {"platformName": "Android", "appium:udid": self.serial, "appium:adbPort": ADB_SERVER_PORT}

    def boot(self, *, headless: bool = False, timeout: float = 300) -> bool:
        """Start the device when it is off and wait until Android is ready. True when this call started it."""
        deadline = time.monotonic() + timeout
        started = self.status in ("stopped", "error")
        if started:
            self.call("start_device", headless=headless)
        while (record := self.call("get_device"))["status"] != "running":
            if record["status"] in ("stopped", "error"):
                raise EmuFleetError("boot_failed", record["error_message"] or f"{self.name} stopped during its boot.")
            if time.monotonic() > deadline:
                raise EmuFleetError("timeout", f"{self.name} did not start in {timeout:.0f} seconds.")
            time.sleep(_BOOT_POLL)
        return started

    def stop(self) -> None:
        self.call("stop_device")

    def load_checkpoint(self, name: str, *, headless: bool = False) -> None:
        """Put the device back to a checkpoint, and wait until it answers again.

        The Android emulator sometimes hangs or ends while it loads one. A second load wakes a device that hangs, and a
        restart brings back one that ended. `headless` is for that restart.
        """
        for restart in (False, False, True):
            if restart:
                self._restart(headless=headless)
            if self._load(name):
                return
        raise EmuFleetError(
            "timeout",
            f"{self.name} does not answer after the checkpoint {name}. Save the checkpoint again in EmuFleet.",
        )

    def _load(self, name: str) -> bool:
        """False when the emulator failed. A load that EmuFleet refuses, such as of an unknown checkpoint, raises."""
        arguments = {"device_id": self.id, "name": name}
        try:
            self.fleet._request("/v1/tools/load_snapshot", arguments, timeout=_LOAD_TIMEOUT)
        except EmuFleetError as error:
            if error.kind in ("not_running", "timeout"):
                return False
            raise
        # adb loses the device for a moment, because the loaded state knows nothing of the connection.
        deadline = time.monotonic() + _ANSWER_TIMEOUT
        while time.monotonic() < deadline:
            if self._answers():
                return True
            time.sleep(_ANSWER_POLL)
        return False

    def _answers(self) -> bool:
        try:
            return bool(self.call("shell", command="true", timeout_seconds=5)["exit_code"] == 0)
        except EmuFleetError as error:
            if error.kind == "off":
                raise
            return False

    def _restart(self, *, headless: bool) -> None:
        try:
            self.stop()
        except EmuFleetError as error:
            # An emulator that ended cannot be stopped. The start below is what counts.
            if error.kind == "off":
                raise
        self.boot(headless=headless)

    def install(self, path: str | os.PathLike[str], *, grant_permissions: bool = True) -> None:
        """Install an APK, APKS, XAPK or APKM file. A version that is on the device is replaced."""
        self.call("install_apk", path=str(Path(path).resolve()), reinstall=True, grant_permissions=grant_permissions)

    def launch(self, package: str) -> None:
        self.call("launch_app", package=package)

    def shell(self, command: str, *, timeout: int = 30) -> str:
        """The standard output of a shell command. Fails when the command does."""
        result = self.call("shell", command=command, timeout_seconds=timeout)
        if result["exit_code"]:
            raise EmuFleetError(
                "shell", f"{command!r} ended with code {result['exit_code']}: {result['stderr'].strip()}"
            )
        return str(result["stdout"])

    def tap(self, x: float, y: float) -> None:
        self.call("tap", x=x, y=y)

    def type_text(self, text: str) -> None:
        self.call("type_text", text=text)

    def press(self, key: str) -> None:
        """Press a key, for example `HOME` or `BACK`."""
        self.call("press_key", key=key)

    def screenshot(self) -> bytes:
        """The screen as PNG."""
        return base64.b64decode(self.call("screenshot")["image_base64"])

    def log(self, lines: int = 500) -> str:
        """The last lines of logcat."""
        return str(self.call("logcat_tail", lines=lines)["text"])
