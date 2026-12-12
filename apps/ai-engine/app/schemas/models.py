from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class AudioAnalyzeRequest(BaseModel):
    source_path: str = Field(min_length=1)


class SilenceSettings(BaseModel):
    threshold_db: float = Field(default=-40.0, ge=-120.0, le=0.0)
    min_silence_duration: float = Field(default=0.5, ge=0.0, le=60.0)
    min_speech_duration: float = Field(default=0.25, ge=0.0, le=60.0)
    pre_speech_padding: float = Field(default=0.1, ge=0.0, le=10.0)
    post_speech_padding: float = Field(default=0.1, ge=0.0, le=10.0)
    noise_tolerance: float = Field(default=0.05, ge=0.0, le=1.0)
    sensitivity: float = Field(default=0.5, ge=0.0, le=1.0)
    preserve_breathing: bool = True
    preserve_background_music: bool = True
    preserve_short_pauses: bool = True
    # Retained for wire compatibility; it is a client display mode, not a
    # detection parameter, and does not change engine output.
    preview_mode: bool = True


class SilenceDetectionRequest(BaseModel):
    source_path: str
    settings: SilenceSettings = Field(default_factory=SilenceSettings)


class SilenceRegion(BaseModel):
    start: float
    end: float
    duration: float
    confidence: float


class SilenceDetectionResponse(BaseModel):
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    duration: float
    silence_regions: list[SilenceRegion]
    estimated_removable_duration: float
    job_id: str | None = None
    detector_metadata: dict[str, Any] = Field(default_factory=dict)


class TranscriptionRequest(BaseModel):
    source_path: str
    language: str | None = "am"
    model_size: str = "small"
    device: str | None = None
    compute_type: str | None = None
    word_timestamps: bool = True
    chunk_length_seconds: int = Field(default=300, ge=1, le=3600)


class TranscriptWord(BaseModel):
    start: float
    end: float
    text: str
    confidence: float | None = None


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    confidence: float | None = None
    words: list[TranscriptWord] = Field(default_factory=list)


class TranscriptionResponse(BaseModel):
    status: Literal["completed", "failed", "cancelled", "queued", "running"]
    language: str
    segments: list[TranscriptSegment]
    job_id: str | None = None
    progress: float = 0.0


class CaptionSegmentRequest(BaseModel):
    segments: list[TranscriptSegment]
    max_chars_per_line: int = Field(default=42, ge=1, le=500)
    max_lines: int = Field(default=2, ge=1, le=10)
    min_duration: float = Field(default=1.0, ge=0.0, le=60.0)
    max_duration: float = Field(default=6.0, ge=0.0, le=600.0)
    reading_speed_cps: float = Field(default=17.0, gt=0.0, le=200.0)


class CaptionSegment(BaseModel):
    start: float
    end: float
    text: str


class CaptionExportRequest(BaseModel):
    captions: list[CaptionSegment]
    format: Literal["srt", "vtt", "ass"] = "srt"
    output_path: str | None = None
    style: dict = Field(default_factory=dict)


class PremiereTranscriptWordInput(BaseModel):
    """Word as supplied by the ASR client; timings may be absent."""

    start: float | None = None
    end: float | None = None
    text: str = ""
    confidence: float | None = None


class PremiereTranscriptCaptionInput(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str = ""
    words: list[PremiereTranscriptWordInput] = Field(default_factory=list)


class PremiereTranscriptRequest(BaseModel):
    captions: list[PremiereTranscriptCaptionInput] = Field(default_factory=list)
    language: str | None = None


class FontValidationRequest(BaseModel):
    font_path: str | None = None
    family: str | None = None


class FontValidationResponse(BaseModel):
    available: bool
    family: str
    path: str | None = None
    message: str


class JobStatusResponse(BaseModel):
    job_id: str
    job_type: str
    status: str
    progress: float
    error: str | None = None
    result: dict | None = None
