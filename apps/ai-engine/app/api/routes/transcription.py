from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, Query

from app.config import settings
from app.core.exceptions import ProcessingError
from app.core.security import validate_source_path, verify_token
from app.engines.speech.transcript_corrector import correct_transcript
from app.engines.speech.whisper_engine import create_recognizer
from app.schemas.models import (
    TranscriptionRequest,
    TranscriptionResponse,
    TranscriptSegment,
)
from app.utils.ffmpeg import probe_audio_duration
from app.workers.jobs import Job, job_manager

router = APIRouter(dependencies=[Depends(verify_token)])


def _run_transcription_sync(job: Job, request: TranscriptionRequest) -> dict:
    job.progress = 0.05
    job.check_cancelled()
    source = validate_source_path(request.source_path, settings.max_upload_bytes)
    job.progress = 0.15
    job.check_cancelled()

    duration = probe_audio_duration(source)
    if duration > settings.max_audio_duration_seconds:
        raise ProcessingError(
            f"Audio duration {duration:.1f}s exceeds limit of {settings.max_audio_duration_seconds:.1f}s"
        )
    job.progress = 0.25
    job.check_cancelled()

    device = request.device or settings.device
    compute_type = request.compute_type or settings.compute_type
    recognizer = create_recognizer(request.model_size, device, compute_type, str(settings.model_dir))

    def _on_chunk_progress(fraction: float) -> None:
        job.progress = min(0.85, 0.25 + 0.6 * max(0.0, min(1.0, fraction)))

    with job_manager.inference_slot():
        job.check_cancelled()
        language, segments = recognizer.transcribe_chunked(
            source,
            request.language,
            request.word_timestamps,
            chunk_length_seconds=request.chunk_length_seconds,
            total_duration=duration,
            cancel_event=job.cancel_event,
            progress_callback=_on_chunk_progress,
        )
    job.progress = 0.88
    corrected_segments = []
    for segment in segments:
        job.check_cancelled()
        corrected_segments.append(
            TranscriptSegment(
                start=segment.start,
                end=segment.end,
                text=correct_transcript(segment.text) if language and language.startswith("am") else segment.text,
                confidence=segment.confidence,
                words=segment.words,
            )
        )
    job.progress = 0.95
    return {
        "status": "completed",
        "language": language or request.language or "unknown",
        "segments": [segment.model_dump() for segment in corrected_segments],
    }


async def _run_transcription(job: Job, request: TranscriptionRequest) -> dict:
    return await job_manager.run_blocking(_run_transcription_sync, job, request)


@router.post("/transcription/jobs", response_model=TranscriptionResponse)
async def create_transcription_job(
    request: TranscriptionRequest,
    sync: bool = Query(default=False),
) -> TranscriptionResponse:
    job = job_manager.create("transcription")
    if sync:
        try:
            result = await _run_transcription(job, request)
        except asyncio.CancelledError:
            # Client disconnected: stop chunk extraction/inference cooperatively.
            job.cancel()
            raise
        return TranscriptionResponse(job_id=job.job_id, progress=1.0, **result)
    job_manager.start(job, lambda j: _run_transcription(j, request))
    return TranscriptionResponse(
        status="queued",
        language=request.language or "unknown",
        segments=[],
        job_id=job.job_id,
        progress=0.0,
    )


@router.get("/transcription/jobs/{job_id}", response_model=TranscriptionResponse)
async def get_transcription_job(job_id: str) -> TranscriptionResponse:
    job = job_manager.get(job_id)
    if job.status == "completed" and job.result:
        return TranscriptionResponse(
            status="completed",
            language=job.result.get("language", "unknown"),
            segments=job.result.get("segments", []),
            job_id=job.job_id,
            progress=job.progress,
        )
    return TranscriptionResponse(
        status=job.status,  # type: ignore[arg-type]
        language="unknown",
        segments=[],
        job_id=job.job_id,
        progress=job.progress,
    )
