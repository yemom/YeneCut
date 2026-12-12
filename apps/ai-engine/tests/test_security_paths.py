from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.exceptions import SecurityError
from app.core.security import (
    authorize_media_path,
    authorize_media_root,
    authorize_output_root,
    clear_path_authorizations,
    validate_output_path,
    validate_source_path,
    write_validated_output,
)


def _write_wav(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"RIFF" + (36).to_bytes(4, "little") + b"WAVE" + b"\x00" * 32)
    return path


@pytest.fixture(autouse=True)
def _clean_auth(monkeypatch):
    clear_path_authorizations()
    monkeypatch.delenv("YENECUT_MEDIA_ROOT", raising=False)
    monkeypatch.delenv("YENECUT_MEDIA_ROOTS", raising=False)
    monkeypatch.delenv("YENECUT_OUTPUT_ROOT", raising=False)
    monkeypatch.delenv("YENECUT_OUTPUT_ROOTS", raising=False)
    yield
    clear_path_authorizations()


def test_default_deny_unapproved_media_and_output_paths(tmp_path):
    wav = _write_wav(tmp_path / "unapproved.wav")
    with pytest.raises(SecurityError, match="not in an approved media location"):
        validate_source_path(str(wav), max_bytes=1024 * 1024)

    with pytest.raises(SecurityError, match="not within an approved output directory"):
        validate_output_path(str(tmp_path / "out.srt"))


def test_allowed_paths_via_env_and_explicit_authorization(tmp_path, monkeypatch):
    media_dir = tmp_path / "media"
    media_dir.mkdir()
    wav1 = _write_wav(media_dir / "clip1.wav")
    wav2 = _write_wav(tmp_path / "selected" / "clip2.wav")

    monkeypatch.setenv("YENECUT_MEDIA_ROOT", str(media_dir))
    assert validate_source_path(str(wav1), max_bytes=1024 * 1024) == wav1.resolve()

    # Outside YENECUT_MEDIA_ROOT is denied until explicitly authorized
    with pytest.raises(SecurityError, match="not in an approved media location"):
        validate_source_path(str(wav2), max_bytes=1024 * 1024)

    authorize_media_path(wav2)
    assert validate_source_path(str(wav2), max_bytes=1024 * 1024) == wav2.resolve()


def test_paths_outside_approved_locations_denied(tmp_path):
    approved = tmp_path / "approved"
    outside = tmp_path / "outside"
    approved.mkdir()
    outside.mkdir()
    wav_outside = _write_wav(outside / "secret.wav")

    authorize_media_root(approved)
    with pytest.raises(SecurityError, match="not in an approved media location"):
        validate_source_path(str(wav_outside), max_bytes=1024 * 1024)


@pytest.mark.parametrize(
    "bad_path",
    [
        r"\\server\share\clip.wav",
        r"//server/share/clip.wav",
    ],
)
def test_rejects_unc_paths(bad_path):
    with pytest.raises(SecurityError, match="UNC network paths are not allowed"):
        validate_source_path(bad_path, max_bytes=1024 * 1024)
    with pytest.raises(SecurityError, match="UNC network paths are not allowed"):
        validate_output_path(bad_path.replace(".wav", ".srt"))


@pytest.mark.parametrize(
    "bad_path",
    [
        r"\\?\C:\media\clip.wav",
        r"\\?\UNC\server\share\clip.wav",
        r"\\.\COM1",
        r"\\.\PhysicalDrive0",
    ],
)
def test_rejects_extended_and_device_paths(bad_path):
    with pytest.raises(SecurityError, match="device and extended paths are not allowed"):
        validate_source_path(bad_path, max_bytes=1024 * 1024)


@pytest.mark.parametrize("name", ["CON.wav", "PRN.wav", "AUX.mp4", "NUL.flac", "COM1.wav", "LPT9.ogg", "CON .wav"])
def test_rejects_windows_reserved_names(name, tmp_path):
    authorize_media_root(tmp_path)
    with pytest.raises(SecurityError, match="Windows reserved device name"):
        validate_source_path(str(tmp_path / name), max_bytes=1024 * 1024)


def test_rejects_symlinks_and_junctions(tmp_path, monkeypatch):
    approved = tmp_path / "approved"
    approved.mkdir()
    authorize_media_root(approved)

    real_wav = _write_wav(tmp_path / "outside.wav")
    link_wav = approved / "link.wav"

    # Try real symlink first; fall back to monkeypatched realpath if OS privilege is absent.
    try:
        os.symlink(real_wav, link_wav)
        with pytest.raises(SecurityError, match="symlink or junction is not allowed"):
            validate_source_path(str(link_wav), max_bytes=1024 * 1024)
    except OSError:
        monkeypatch.setattr("os.path.realpath", lambda p: str(real_wav))
        local_wav = _write_wav(approved / "local.wav")
        with pytest.raises(SecurityError, match="symlink or junction is not allowed"):
            validate_source_path(str(local_wav), max_bytes=1024 * 1024)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows junction test")
def test_rejects_windows_junction(tmp_path):
    approved = tmp_path / "approved"
    outside = tmp_path / "outside"
    approved.mkdir()
    outside.mkdir()
    _write_wav(outside / "clip.wav")
    authorize_media_root(approved)

    junction = approved / "junc"
    proc = subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(junction), str(outside)],
        capture_output=True,
        text=True,
    )
    if proc.returncode == 0 and junction.exists():
        with pytest.raises(SecurityError, match="symlink or junction is not allowed"):
            validate_source_path(str(junction / "clip.wav"), max_bytes=1024 * 1024)


def test_output_directory_escape_attempts_denied(tmp_path):
    export_dir = tmp_path / "exports"
    authorize_output_root(export_dir)

    # Traversal out of approved output directory
    escaped = str(export_dir / ".." / "outside.srt")
    with pytest.raises(SecurityError, match="not within an approved output directory"):
        validate_output_path(escaped)

    # Relative path rejected
    with pytest.raises(SecurityError, match="must be absolute"):
        validate_output_path("relative.srt")


def test_existing_file_overwrite_behavior(tmp_path):
    export_dir = tmp_path / "exports"
    authorize_output_root(export_dir)
    target = export_dir / "captions.srt"

    write_validated_output(str(target), "first", allow_overwrite=False)
    assert target.read_text(encoding="utf-8") == "first"

    # Disallowed overwrite must fail and preserve original content
    with pytest.raises(SecurityError, match="already exists and overwrite is disabled"):
        write_validated_output(str(target), "second", allow_overwrite=False)
    assert target.read_text(encoding="utf-8") == "first"

    # Explicit overwrite succeeds atomically
    write_validated_output(str(target), "updated", allow_overwrite=True)
    assert target.read_text(encoding="utf-8") == "updated"


def test_api_authorization_requires_valid_token(tmp_path, monkeypatch):
    os.environ["YENECUT_ENGINE_TOKEN"] = "test-token"
    from app.main import app

    wav = _write_wav(tmp_path / "clip.wav")
    client = TestClient(app)

    # Missing token -> 401
    resp = client.post("/api/v1/security/authorize-media", json={"path": str(wav)})
    assert resp.status_code == 401

    # Invalid token -> 401
    resp = client.post(
        "/api/v1/security/authorize-media",
        headers={"X-YeneCut-Token": "wrong"},
        json={"path": str(wav)},
    )
    assert resp.status_code == 401

    # Valid token -> 200 and authorizes media path
    resp = client.post(
        "/api/v1/security/authorize-media",
        headers={"X-YeneCut-Token": "test-token"},
        json={"path": str(wav)},
    )
    assert resp.status_code == 200
    assert resp.json()["authorized"] is True
    assert validate_source_path(str(wav), max_bytes=1024 * 1024) == wav.resolve()


def test_api_domain_errors_map_to_meaningful_http_statuses(tmp_path, monkeypatch):
    """Authorization/validation/missing-job errors must not surface as HTTP 500."""
    import app.core.security as security_module
    from app.main import app

    monkeypatch.setattr(security_module, "engine_token", lambda: "handler-test-token")
    headers = {"X-YeneCut-Token": "handler-test-token"}
    client = TestClient(app, raise_server_exceptions=False)

    wav = _write_wav(tmp_path / "not-authorized.wav")

    # Unauthorized media path -> 403 security_error (not 500).
    resp = client.post("/api/v1/audio/analyze", headers=headers, json={"source_path": str(wav)})
    assert resp.status_code == 403, resp.text
    assert resp.json()["error"] == "security_error"

    # Domain validation -> 400 validation_error.
    resp = client.post("/api/v1/fonts/validate", headers=headers, json={})
    assert resp.status_code == 400, resp.text
    assert resp.json()["error"] == "validation_error"

    # Unknown job -> 404 job_not_found.
    resp = client.get("/api/v1/jobs/does-not-exist", headers=headers)
    assert resp.status_code == 404, resp.text
    assert resp.json()["error"] == "job_not_found"
