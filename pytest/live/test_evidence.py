"""What a failed test leaves behind, in a pytest run of its own inside of this one."""

from __future__ import annotations

from pathlib import Path

import pytest

from pytest_emufleet.client import data_dir

pytest_plugins = ["pytester"]

DATA = data_dir()
"""Found before `pytester` takes the home folder away."""


def test_a_failed_test_keeps_its_picture_and_log(
    pytester: pytest.Pytester, pytestconfig: pytest.Config, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("EMUFLEET_DATA_DIR", str(DATA))
    app = Path(pytestconfig.getoption("emufleet_app")).resolve()
    pytester.makepyfile("def test_it(emufleet_app): emufleet_app.wait_for('text=Nowhere', timeout=1)")
    result = pytester.runpytest_subprocess(f"--emufleet-app={app}", "--emufleet-artifacts=out")
    result.assert_outcomes(failed=1)
    kept = {path.suffix: path.read_bytes() for path in (pytester.path / "out").iterdir()}
    assert kept[".png"].startswith(b"\x89PNG")
    assert kept[".log"]
