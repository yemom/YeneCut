from __future__ import annotations

from fastapi import APIRouter, Depends

from app.config import settings
from app.core.security import validate_source_path, verify_token
from app.engines.audio.audio_loader import load_wav
from app.engines.audio.audio_normalizer import prepare_audio
from app.schemas.models import AudioAnalyzeRequest
from app.workers.jobs import job_manager

router = APIRouter(dependencies=[Depends(verify_token)])


def _analyze_audio_sync(request: AudioAnalyzeRequest) -> dict:
    source = validate_source_path(request.source_path, settings.max_upload_bytes)
    from app.engines.audio.audio_extractor import extract_audio

    audio_path = extract_audio(source, settings.max_upload_bytes)
    try:
        audio = load_wav(audio_path)
        prepared = prepare_audio(audio, settings.max_audio_duration_seconds)
        return {
            "status": "completed",
            "duration": prepared.duration,
            "sample_rate": prepared.sample_rate,
            "samples": len(prepared.samples),
        }
    finally:
        try:
            audio_path.unlink(missing_ok=True)
        except Exception:
            pass


@router.post("/audio/analyze")
async def analyze_audio(request: AudioAnalyzeRequest) -> dict:
    # Run in the bounded worker pool so concurrent analyses cannot spawn
    # unlimited FFmpeg/WAV-processing threads.
    return await job_manager.run_blocking(_analyze_audio_sync, request)
