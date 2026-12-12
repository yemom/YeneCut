"""Tests for the engine pairing-token management (app/config.py).

Verifies:
- YENECUT_ENGINE_TOKEN env override is honored.
- Tokens are generated, persisted, and reused across restarts.
- Token files are read back from the credentials file.
- is_token_configured() reports correctly.
- verify_token() accepts the correct token and rejects wrong/missing ones.
- /health reports token_set.
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app import config
from app.config import _read_persisted_token, _write_persisted_token, engine_token, is_token_configured, token_file_path
from app.main import app


@pytest.fixture(autouse=True)
def reset_token_state(monkeypatch, tmp_path):
    """Isolate engine_token caching and token file location per test."""
    monkeypatch.setattr(config, "_engine_token", None)
    monkeypatch.setenv("YENECUT_TOKEN_FILE", str(tmp_path / "engine-credentials.json"))
    monkeypatch.delenv("YENECUT_ENGINE_TOKEN", raising=False)
    yield
    monkeypatch.setattr(config, "_engine_token", None)


def test_engine_token_env_override(monkeypatch):
    monkeypatch.setenv("YENECUT_ENGINE_TOKEN", "env-token-123")
    assert engine_token() == "env-token-123"


def test_engine_token_generates_and_persists():
    token = engine_token()
    assert token and isinstance(token, str)
    # Persisted in the credentials file
    assert token_file_path().exists()
    data = json.loads(token_file_path().read_text(encoding="utf-8"))
    assert data["token"] == token
    assert data["port"] == 8765
    assert data["host"] == "127.0.0.1"


def test_engine_token_reuses_cached_value():
    assert engine_token() == engine_token()


def test_engine_token_concurrent_initialization_is_consistent(monkeypatch):
    import threading
    import time

    def slow_read() -> None:
        time.sleep(0.05)
        return None

    written: list[str] = []
    monkeypatch.setattr(config, "_read_persisted_token", slow_read)
    monkeypatch.setattr(config, "_write_persisted_token", written.append)

    results: list[str] = []
    barrier = threading.Barrier(8)

    def worker() -> None:
        barrier.wait()
        results.append(engine_token())

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert len(results) == 8
    assert len(set(results)) == 1, "concurrent callers received different tokens"
    assert len(written) == 1, "token was generated/persisted more than once"


def test_engine_token_reuses_existing_persisted_file():
    token_file_path().parent.mkdir(parents=True, exist_ok=True)
    token_file_path().write_text(json.dumps({"token": "preset-token", "port": 9000}), encoding="utf-8")
    assert engine_token() == "preset-token"
    assert config._engine_token == "preset-token"


def test_is_token_configured_false_then_true(tmp_path):
    assert is_token_configured() is False
    _write_persisted_token("some-token")
    assert is_token_configured() is True
    assert _read_persisted_token() == "some-token"


def test_is_token_configured_env_override(monkeypatch):
    monkeypatch.setenv("YENECUT_ENGINE_TOKEN", "env-token")
    assert is_token_configured() is True


def test_verify_token_accepts_correct_token():
    from app.core.security import verify_token

    token = engine_token()
    assert verify_token(token) == token


def test_verify_token_rejects_wrong_and_missing():
    from app.core.security import verify_token

    engine_token()
    from fastapi import HTTPException

    with pytest.raises(HTTPException):
        verify_token("wrong-token-value")
    with pytest.raises(HTTPException):
        verify_token(None)


def test_health_reports_token_set(monkeypatch):
    monkeypatch.setenv("YENECUT_ENGINE_TOKEN", "test-token")
    client = TestClient(app)
    data = client.get("/health").json()
    assert data["status"] == "ok"
    assert data["token_set"] is True
    assert "ffmpeg_available" in data


def test_persisted_token_file_has_no_placeholder_default():
    """The engine must not default to a dev credential."""
    token = engine_token()
    assert token != "yenecut-dev-token"
    assert len(token) >= 20
