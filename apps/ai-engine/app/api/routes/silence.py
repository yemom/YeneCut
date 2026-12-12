from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, Query

from app.api.routes.jobs import router as jobs_router  # noqa: F401
from app.config import settings
from app.core.security import validate_source_path, verify_token
from app.engines.silence.silence_pipeline import analyze_silence_file
from app.schemas.models import SilenceDetectionRequest, SilenceDetectionResponse
from app.workers.jobs import Job, job_manager

router = APIRouter(dependencies=[Depends(verify_token)])


def _run_silence_sync(job: Job, request: SilenceDetectionRequest) -> dict:
    job.progress = 0.05
    job.check_cancelled()
    source = validate_source_path(request.source_path, settings.max_upload_bytes)
    job.progress = 0.15
    with job_manager.inference_slot():
        job.check_cancelled()
        result = analyze_silence_file(
            source,
            request.settings,
            max_bytes=settings.max_upload_bytes,
            max_duration=settings.max_audio_duration_seconds,
            vad_provider=settings.vad_provider,
            cancel_event=job.cancel_event,
        )
    job.progress = 0.95
    return {
        "status": "completed",
        "duration": result.duration,
        "silence_regions": [region.model_dump() for region in result.regions],
        "estimated_removable_duration": result.estimated_removable_duration,
        "detector_metadata": result.detector_metadata,
    }


async def _run_silence(job: Job, request: SilenceDetectionRequest) -> dict:
    return await job_manager.run_blocking(_run_silence_sync, job, request)


@router.post("/silence/detect", response_model=SilenceDetectionResponse)
async def detect_silence(
    request: SilenceDetectionRequest,
    sync: bool = Query(default=False),
) -> SilenceDetectionResponse:
    job = job_manager.create("silence")
    if sync:
        try:
            result = await _run_silence(job, request)
        except asyncio.CancelledError:
            # Client disconnected: stop FFmpeg/VAD work and let the worker clean up.
            job.cancel()
            raise
        return SilenceDetectionResponse(job_id=job.job_id, **result)
    job_manager.start(job, lambda j: _run_silence(j, request))
    return SilenceDetectionResponse(
        status="queued",
        duration=0.0,
        silence_regions=[],
        estimated_removable_duration=0.0,
        job_id=job.job_id,
    )
