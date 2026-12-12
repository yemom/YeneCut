from __future__ import annotations

import json
import logging
import os
import secrets
import threading
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger("yenecut.config")


@dataclass(frozen=True)
class Settings:
    app_name: str = "YeneCut AI Engine"
    app_version: str = "0.2.0"
    host: str = "127.0.0.1"
    port: int = 8765
    token: str = ""
    max_upload_bytes: int = 2 * 1024 * 1024 * 1024
    max_audio_duration_seconds: float = 6 * 60 * 60
    temp_dir: Path = Path(os.getenv("YENECUT_TEMP_DIR", str(Path.home() / ".yenecut" / "tmp")))
    model_dir: Path = Path(os.getenv("YENECUT_MODEL_DIR", str(Path.home() / ".yenecut" / "models")))
    default_whisper_model: str = os.getenv("YENECUT_WHISPER_MODEL", "small")
    vad_provider: str = os.getenv("YENECUT_VAD_PROVIDER", "auto")
    device: str = os.getenv("YENECUT_DEVICE", "cpu")
    compute_type: str = os.getenv("YENECUT_COMPUTE_TYPE", "int8")
    # Executable discovery precedence:
    #   1. YENECUT_FFMPEG_PATH (explicit project setting)
    #   2. FFMPEG_PATH (common Windows environment variable)
    #   3. "ffmpeg" resolved through PATH
    ffmpeg_path: str = os.getenv("YENECUT_FFMPEG_PATH") or os.getenv("FFMPEG_PATH") or "ffmpeg"
    # Optional explicit ffprobe; derived from ffmpeg_path when empty.
    ffprobe_path: str = os.getenv("YENECUT_FFPROBE_PATH") or os.getenv("FFPROBE_PATH") or ""
    request_timeout_seconds: int = int(os.getenv("YENECUT_REQUEST_TIMEOUT", "3600"))
    max_inference_concurrency: int = int(os.getenv("YENECUT_MAX_INFERENCE_CONCURRENCY", "1"))

    def ensure_dirs(self) -> None:
        self.temp_dir.mkdir(parents=True, exist_ok=True)
        self.model_dir.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_dirs()


def token_file_path() -> Path:
    """Canonical location of the machine-local pairing credentials file."""
    override = os.getenv("YENECUT_TOKEN_FILE")
    if override:
        return Path(override).expanduser()
    local_app_data = os.getenv("LOCALAPPDATA")
    base = Path(local_app_data) if local_app_data else Path.home() / "AppData" / "Local"
    return base / "YeneCut" / "engine-credentials.json"


def _read_persisted_token() -> str | None:
    try:
        data = json.loads(token_file_path().read_text(encoding="utf-8"))
        token = data.get("token")
        if isinstance(token, str) and token.strip():
            return token
    except Exception:
        return None
    return None


def _write_persisted_token(token: str) -> None:
    path = token_file_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        data: dict = {}
        try:
            existing = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                data = existing
        except Exception:
            pass
        data["token"] = token
        data.setdefault("port", settings.port)
        data.setdefault("host", settings.host)
        path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    except Exception as exc:
        # Never fail the engine because the token file could not be written;
        # the token stays valid for this process lifetime only.
        logger.warning("Could not persist pairing token to %s: %s", path, exc)


_engine_token: str | None = None
_engine_token_lock = threading.Lock()


def engine_token() -> str:
    """Return the pairing token for the local engine.

    Resolution order:
    1. ``YENECUT_ENGINE_TOKEN`` environment variable (explicit override).
    2. Token persisted in the credentials file (shared with setup-ai-engine.ps1).
    3. A newly generated cryptographically secure token, persisted for reuse.

    The token is never logged and never returned in diagnostics; only its
    storage location is mentioned in logs. The token must be presented via
    the ``X-YeneCut-Token`` header on every authenticated request.
    """
    global _engine_token
    if _engine_token is not None:
        return _engine_token
    # verify_token() is invoked from worker threads, so first use can be
    # concurrent. Double-checked locking guarantees one token for the process.
    with _engine_token_lock:
        if _engine_token is None:
            env_token = os.getenv("YENECUT_ENGINE_TOKEN")
            if env_token and env_token.strip():
                _engine_token = env_token
            else:
                persisted = _read_persisted_token()
                if persisted:
                    _engine_token = persisted
                else:
                    _engine_token = secrets.token_urlsafe(24)
                    _write_persisted_token(_engine_token)
                    logger.info(
                        "Generated a new local pairing token and stored it in %s "
                        "(the token value itself is not logged).",
                        token_file_path(),
                    )
    return _engine_token


def is_token_configured() -> bool:
    """Return True when a usable token is available (env or persisted)."""
    return bool((os.getenv("YENECUT_ENGINE_TOKEN") or "").strip() or _read_persisted_token())


def verify_token(token: str | None = None) -> str:
    """Authenticate a request against the local engine pairing token.

    Delegates to app.core.security.verify_token to keep one source of truth.
    """
    # Imported lazily to avoid a circular import (security imports settings).
    from app.core.security import verify_token as _verify_token

    return _verify_token(token)
