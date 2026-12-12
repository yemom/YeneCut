from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.engines.audio.audio_extractor import extract_audio
from app.engines.audio.audio_loader import load_wav
from app.engines.audio.audio_normalizer import prepare_audio
from app.engines.silence.cut_recommender import recommend_cuts
from app.engines.silence.silence_analyzer import (
    filter_background_music_intervals,
    filter_intervals,
    merge_intervals,
    speech_to_silence,
)
from app.engines.silence.vad_detector import create_vad_detector
from app.schemas.models import SilenceRegion, SilenceSettings


@dataclass
class SilenceAnalysisResult:
    duration: float
    regions: list[SilenceRegion]
    detector_metadata: dict[str, Any] = field(default_factory=dict)
    estimated_removable_duration: float = 0.0


def analyze_silence_file(
    source_path: Path,
    settings: SilenceSettings,
    *,
    max_bytes: int,
    max_duration: float,
    vad_provider: str = "auto",
    cancel_event: Any = None,
) -> SilenceAnalysisResult:
    """Full silence pipeline for one authorized media file.

    Shared by the HTTP route and the offline evaluation harness so there is
    exactly one implementation of extraction, VAD, filtering, and recommendation.
    The caller is responsible for path authorization (``validate_source_path``
    or ``authorize_media_path``).
    """
    audio_path = extract_audio(source_path, max_bytes, cancel_event=cancel_event)
    try:
        audio = load_wav(audio_path)
        prepared = prepare_audio(audio, max_duration)

        detector = create_vad_detector(
            threshold_db=settings.threshold_db,
            min_speech_duration=settings.min_speech_duration,
            vad_provider=vad_provider,
            noise_tolerance=settings.noise_tolerance,
            sensitivity=settings.sensitivity,
            preserve_breathing=settings.preserve_breathing,
        )
        speech = detector.detect(prepared.samples, prepared.sample_rate)

        silence = speech_to_silence(speech, prepared.duration)
        silence = merge_intervals(silence, gap=0.1)
        silence = filter_intervals(silence, settings.min_silence_duration)
        if settings.preserve_background_music:
            silence = filter_background_music_intervals(
                prepared.samples,
                prepared.sample_rate,
                silence,
            )
        cuts = recommend_cuts(silence, settings, prepared.duration)
        estimated = sum(region.duration for region in cuts)
        return SilenceAnalysisResult(
            duration=prepared.duration,
            regions=cuts,
            detector_metadata=detector.get_metadata(),
            estimated_removable_duration=round(estimated, 4),
        )
    finally:
        try:
            audio_path.unlink(missing_ok=True)
        except Exception:
            pass
