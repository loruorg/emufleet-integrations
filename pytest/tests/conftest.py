from __future__ import annotations

import base64
import copy
import hashlib
import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest

pytest_plugins = ["pytester"]
TOKEN = "test-token"
STANDBY = Path(__file__).parents[2] / "mcp/src/standby.json"
"""The tools of the app, as it lists them itself."""
SCHEMAS = {tool["name"]: tool["inputSchema"] for tool in json.loads(STANDBY.read_text(encoding="utf-8"))["tools"]}
VALUES = {"battery": {"percent": 80, "status": "discharging"}, "network": {"kind": "wifi"}, "files": []}


class Refusal(Exception):
    def __init__(self, status: int, kind: str, message: str) -> None:
        super().__init__(message)
        self.status, self.kind, self.message = status, kind, message


class FakeEmuFleet:
    """Answers as EmuFleet does, and refuses a tool or an argument that it does not have."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.phones: list[dict[str, Any]] = []
        self.apps: list[dict[str, Any]] = []
        self.add_phone("Test")
        self.add_app("Notes", "p1")

    def tools(self) -> list[str]:
        return [name for name, _ in self.calls]

    def add_phone(self, name: str, model: str = "xiaomi-14", country: str = "DE") -> dict[str, Any]:
        phone = {"id": f"p{len(self.calls) + 1}", "name": name, "model_id": model, "country": country, "changed": []}
        self.phones.append(phone | {"device": copy.deepcopy(VALUES)})
        return self.phones[-1]

    def add_app(self, name: str, phone: str) -> dict[str, Any]:
        for app in self.apps:
            if app["name"] == name and app["phoneId"] == phone:
                return app
        app = {"id": f"a{len(self.calls) + 1}", "phoneId": phone, "name": name, "package": "org.example.notes"}
        self.apps.append(app | {"state": "stopped", "adbAddress": None, "needsRestart": False, "failure": None})
        return self.apps[-1]

    def run(self, tool: str, arguments: dict[str, Any]) -> Any:
        self.calls.append((tool, arguments))
        if tool not in SCHEMAS:
            raise Refusal(404, "not_found", f"Unknown tool: {tool}")
        schema = SCHEMAS[tool]
        if not set(schema["required"]) <= set(arguments) <= set(schema["properties"]):
            raise Refusal(400, "invalid_argument", f"Invalid arguments for {tool}: {arguments}")
        return getattr(self, f"_{tool}")(**arguments)

    def _phone(self, key: str) -> dict[str, Any]:
        for phone in self.phones:
            if key in (phone["id"], phone["name"]):
                return phone
        raise Refusal(404, "not_found", f'No phone has the id or name "{key}". Call list_phones.')

    def _app(self, key: str) -> dict[str, Any]:
        return next(app for app in self.apps if app["id"] == key)

    def _list_phones(self) -> Any:
        return {"phones": self.phones}

    def _list_phone_models(self) -> Any:
        return {"models": [{"id": "google-pixel-8"}, {"id": "samsung-galaxy-s24"}]}

    def _get_phone(self, phone_id: str, groups: list[str] | None = None) -> Any:
        phone = self._phone(phone_id)
        device = {name: value for name, value in phone["device"].items() if groups is None or name in groups}
        return phone | {"device": device}

    def _create_phone(self, model_id: str, name: str, country: str = "US") -> Any:
        return self.add_phone(name, model_id, country)

    def _duplicate_phone(self, phone_id: str) -> Any:
        return self.add_phone(f"{self._phone(phone_id)['name']} 2")

    def _remove_phone(self, phone_id: str) -> Any:
        self.phones.remove(self._phone(phone_id))
        self.apps = [app for app in self.apps if app["phoneId"] != phone_id]
        return {"removed": True}

    def _update_phone(self, phone_id: str, device: dict[str, Any]) -> Any:
        phone = self._phone(phone_id)
        for group, change in device.items():
            if change is None:
                phone["device"][group] = copy.deepcopy(VALUES[group])
                phone["changed"] = [path for path in phone["changed"] if not path.startswith(group)]
            elif isinstance(change, dict):
                phone["device"][group] |= change
                phone["changed"] = sorted({*phone["changed"], *(f"{group}.{name}" for name in change)})
            else:
                phone["device"][group] = change
                phone["changed"] = sorted({*phone["changed"], group})
        return phone

    def _list_computer_apps(self) -> Any:
        return {"ready": True, "apps": self.apps}

    def _add_computer_app(self, paths: list[str], phone_id: str) -> Any:
        return {"app": self.add_app(Path(paths[0]).stem.title(), phone_id), "outcome": "added"}

    def _duplicate_computer_app(self, app_id: str, phone_id: str) -> Any:
        return self.add_app(self._app(app_id)["name"], phone_id)

    def _update_computer_app(self, app_id: str, adb: bool) -> Any:
        app = self._app(app_id)
        if not app["adbAddress"]:
            app.update(adbAddress="127.0.0.1:47500", needsRestart=app["state"] == "running")
        return app

    def _open_computer_app(self, app_id: str) -> Any:
        self._app(app_id).update(state="running", needsRestart=False)
        return self._app(app_id)

    def _close_computer_app(self, app_id: str) -> Any:
        self._app(app_id).update(state="stopped")
        return {"closed": True}

    def _screenshot_computer_app(self, app_id: str) -> Any:
        return {"image_base64": base64.b64encode(b"\x89PNG").decode(), "mime_type": "image/png"}

    def _control_computer_app(self, app_id: str, action: str, arguments: dict[str, Any]) -> Any:
        if self._app(app_id)["state"] != "running":
            raise Refusal(409, "conflict", "Notes is not open. Call open_computer_app first.")
        if arguments.get("selector") == "text=crash":
            failure = {"kind": "crashed", "message": "Notes has crashed.", "detail": "java.lang.Error: it broke"}
            self._app(app_id).update(state="stopped", failure=failure)
        if action == "logs":
            return [{"time_ms": 0, "level": "error", "tag": "App", "message": "it broke", "thread": 1}]
        if action == "shell":
            return {"code": int(arguments["command"] == "false"), "output": "no"}
        return {"ok": True}


@pytest.fixture
def app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeEmuFleet]:
    fake = FakeEmuFleet()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            pass

        def reply(self, status: int, body: object) -> None:
            self.send_response(status)
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

        def do_GET(self) -> None:
            nonce = parse_qs(urlparse(self.path).query)["nonce"][0]
            proof = hashlib.sha256(f"emufleet-proof\0{nonce}\0{TOKEN}".encode()).hexdigest()
            self.reply(200, {"proof": proof})

        def do_POST(self) -> None:
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            try:
                self.reply(200, fake.run(self.path.removeprefix("/v1/tools/"), body))
            except Refusal as refusal:
                self.reply(refusal.status, {"error": {"kind": refusal.kind, "message": refusal.message}})

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    folder = tmp_path / "emufleet-data"
    folder.mkdir()
    (folder / "api-token").write_text(TOKEN)
    (folder / "config.json").write_text(json.dumps({"api": {"port": server.server_port}}))
    monkeypatch.setenv("EMUFLEET_DATA_DIR", str(folder))
    yield fake
    server.shutdown()
    server.server_close()


@pytest.fixture
def adb(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """An adb that writes down how it was called."""
    program = tmp_path / "sdk/platform-tools/adb"
    program.parent.mkdir(parents=True)
    program.write_text(f'#!/bin/sh\necho "$@" >> {tmp_path}/adb.txt\necho "connected to $2"\n')
    program.chmod(0o755)
    monkeypatch.setenv("ANDROID_HOME", str(tmp_path / "sdk"))
    return tmp_path / "adb.txt"
