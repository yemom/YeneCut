from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.routes import audio, captions, fonts, health, jobs, premiere_transcript, security, silence, transcription
from app.config import settings
from app.core.exceptions import (
    EngineUnavailableError,
    JobCancelledError,
    JobNotFoundError,
    ProcessingError,
    SecurityError,
    ValidationError,
)
from app.core.host_validation import install_host_validation

app = FastAPI(title=settings.app_name, version=settings.app_version)

# Loopback-only host allowlist + cross-origin write protection.
install_host_validation(app)


def _make_error_handler(status_code: int, error_code: str):
    async def _handler(_request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status_code,
            content={"detail": str(exc), "error": error_code},
        )

    return _handler


# Domain exceptions must produce meaningful HTTP statuses instead of a bare 500,
# so the plugin can distinguish authorization, validation, and processing errors.
for _exc_type, _status_code, _error_code in (
    (SecurityError, 403, "security_error"),
    (ValidationError, 400, "validation_error"),
    (JobNotFoundError, 404, "job_not_found"),
    (JobCancelledError, 409, "job_cancelled"),
    (EngineUnavailableError, 503, "engine_unavailable"),
    (ProcessingError, 422, "processing_error"),
):
    app.add_exception_handler(_exc_type, _make_error_handler(_status_code, _error_code))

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
