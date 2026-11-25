from __future__ import annotations

from fastapi import FastAPI

from app.api.routes import audio, captions, fonts, health, jobs, premiere_transcript, security, silence, transcription
from app.config import settings

app = FastAPI(title=settings.app_name, version=settings.app_version)

# Health router at /health and /api/v1/health (unauthenticated for availability polling)
app.include_router(health.router)
app.include_router(health.router, prefix="/api/v1")

# Authenticated API routers under /api/v1
app.include_router(audio.router, prefix="/api/v1")
app.include_router(silence.router, prefix="/api/v1")
app.include_router(transcription.router, prefix="/api/v1")
app.include_router(captions.router, prefix="/api/v1")
app.include_router(premiere_transcript.router, prefix="/api/v1")
app.include_router(fonts.router, prefix="/api/v1")
app.include_router(jobs.router, prefix="/api/v1")
app.include_router(security.router, prefix="/api/v1")


@app.get("/")
def root() -> dict:
    return {"service": settings.app_name, "status": "ok"}
