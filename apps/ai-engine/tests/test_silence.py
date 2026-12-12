import os

os.environ["YENECUT_ENGINE_TOKEN"] = "test-token"

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import make_test_wav


@pytest.fixture
def client():
    os.environ.setdefault("YENECUT_ENGINE_TOKEN", "test-token")
    # Re-import settings? settings already loaded; set token env before import in real run.
    from app.config import settings

    # Force token for tests by monkeypatching.
    settings.__dict__["token"] = "test-token" if hasattr(settings, "__dict__") else settings.token
    client = TestClient(app)
    client.headers.update({"X-YeneCut-Token": "test-token"})
    return client


@pytest.fixture
def wav_file(tmp_path: Path) -> Path:
    path = tmp_path / "sample.wav"
    make_test_wav(path)
    return path


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_audio_analyze_rejects_missing_source_path(client):
    response = client.post("/api/v1/audio/analyze", json={})
    assert response.status_code == 422, response.text


def test_audio_analyze_runs_through_bounded_worker_pool(client, wav_file):
    from app.core.security import authorize_media_path, clear_path_authorizations

    clear_path_authorizations()
    authorize_media_path(wav_file)
    try:
        response = client.post("/api/v1/audio/analyze", json={"source_path": str(wav_file)})
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["status"] == "completed"
        assert data["duration"] > 0
        assert data["sample_rate"] == 16000
        assert data["samples"] > 0
    finally:
        clear_path_authorizations()


def test_silence_settings_out_of_range_are_rejected(client, wav_file):
    """Invalid settings must be a 422 validation error, not silently clamped."""
    for bad in (
        {"sensitivity": 2.0},
        {"min_silence_duration": -1.0},
        {"threshold_db": 5.0},
        {"noise_tolerance": 1.5},
    ):
        response = client.post(
            "/api/v1/silence/detect?sync=true",
            json={"source_path": str(wav_file), "settings": bad},
        )
        assert response.status_code == 422, (bad, response.text)


def test_silence_detect_sync(client, wav_file):
    from app.core.security import authorize_media_path, clear_path_authorizations

    clear_path_authorizations()
    authorize_media_path(wav_file)
    try:
        response = client.post(
            "/api/v1/silence/detect?sync=true",
            json={"source_path": str(wav_file), "settings": {"threshold_db": -35.0, "min_silence_duration": 0.3}},
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["status"] == "completed"
        assert data["duration"] > 0
        assert isinstance(data["silence_regions"], list)
        assert data["estimated_removable_duration"] >= 0
        assert "provider" in data.get("detector_metadata", {})
        assert data["detector_metadata"]["provider"] in ("energy", "silero")
    finally:
        clear_path_authorizations()
