from __future__ import annotations

from fastapi import APIRouter

from app.config import is_token_configured, settings
from app.engines.silence.vad_detector import active_vad_provider
from app.utils.ffmpeg import ffmpeg_available
from app.workers.jobs import job_manager

router = APIRouter()


def _whisper_available() -> bool:
    try:
        import faster_whisper  # noqa: F401
        return True
    except ImportError:
        return False


@router.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "ffmpeg_available": ffmpeg_available(),
        "faster_whisper_available": _whisper_available(),
        "vad_provider": active_vad_provider(settings.vad_provider),
        "vad_configured": settings.vad_provider,
        "max_workers": job_manager.max_workers,
        "device": settings.device,
        "compute_type": settings.compute_type,
        "token_set": is_token_configured(),
    }
