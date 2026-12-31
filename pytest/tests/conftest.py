from __future__ import annotations

import base64
import hashlib
import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any, NamedTuple
from urllib.parse import parse_qs, urlparse

import pytest

pytest_plugins = ["pytester"]
TOKEN = "test-token"


class Refusal(NamedTuple):
    status: int
    kind: str
    message: str


class FakeApp:
    """Answers as the EmuFleet app does. A started device boots for one answer. After a checkpoint, adb has no
    connection for one answer."""

    def __init__(self) -> None:
        self.offline = False
        self.crashes = 0
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.device: dict[str, Any] = {"id": "d1", "display_name": "Pixel 8", "port": 0, "error_message": None}
        self.device["status"] = "stopped"

    def tools(self) -> list[str]:
        return [name for name, _ in self.calls]

    def run(self, tool: str, arguments: dict[str, Any]) -> Any:
        self.calls.append((tool, arguments))
        device = self.device
        if tool == "list_devices":
            return [device]
        if arguments["device_id"] not in ("d1", "Pixel 8"):
            return None
        if tool == "start_device":
            device.update(status="booting", port=5554)
        elif tool == "stop_device":
            device.update(status="stopped", port=0)
        elif tool == "logcat_tail":
            return {"text": "E/App: it broke", "lines": 1, "truncated": False}
        elif tool == "screenshot":
            return {"image_base64": base64.b64encode(b"\x89PNG").decode()}
        elif tool == "load_snapshot":
            if self.crashes:
                self.crashes -= 1
                return Refusal(409, "not_running", "The emulator is not running.")
            if arguments["name"] == "unknown":
                return Refusal(404, "not_found", "There is no checkpoint with that name.")
            self.offline = True
        elif tool == "shell" and self.offline:
            self.offline = False
            return {"exit_code": 1, "stdout": "", "stderr": "adb: device offline"}
        elif tool == "shell":
            failed = arguments["command"] == "false"
            return {"exit_code": int(failed), "stdout": "ok\n", "stderr": "no" if failed else ""}
        elif device["status"] == "booting":
            answer = dict(device)
            device["status"] = "running"
            return answer
        return dict(device)


@pytest.fixture
def app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeApp]:
    fake = FakeApp()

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
            answer = fake.run(self.path.removeprefix("/v1/tools/"), body)
            if isinstance(answer, Refusal):
                self.reply(answer.status, {"error": {"kind": answer.kind, "message": answer.message}})
            elif answer is None:
                self.reply(404, {"error": {"kind": "not_found", "message": "No device has that id or name."}})
            else:
                self.reply(200, answer)

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    folder = tmp_path / "emufleet-data"
    folder.mkdir()
    (folder / "api-token").write_text(TOKEN)
    (folder / "config.json").write_text(json.dumps({"sdk_path": None, "api": {"port": server.server_port}}))
    monkeypatch.setenv("EMUFLEET_DATA_DIR", str(folder))
    monkeypatch.setattr("pytest_emufleet.client._BOOT_POLL", 0)
    monkeypatch.setattr("pytest_emufleet.client._ANSWER_POLL", 0)
    yield fake
    server.shutdown()
    server.server_close()
