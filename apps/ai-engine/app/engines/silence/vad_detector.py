from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Protocol

import numpy as np

from app.core.exceptions import EngineUnavailableError

logger = logging.getLogger("yenecut.vad")


class VADDetectorProtocol(Protocol):
    def detect(self, audio: np.ndarray, sample_rate: int) -> list[tuple[float, float]]: ...
    def get_metadata(self) -> dict[str, Any]: ...


def _silero_available() -> bool:
    try:
        import silero_vad  # noqa: F401
        import torch  # noqa: F401
        return True
    except ImportError:
        return False


def active_vad_provider(vad_provider: str = "auto", prefer_silero: bool | None = None) -> str:
    mode = vad_provider.strip().lower() if vad_provider else "auto"
    if prefer_silero is True:
        mode = "silero"
    elif prefer_silero is False and mode == "auto":
        mode = "energy"
    if mode in ("auto", "silero") and _silero_available():
        return "silero"
    return "energy"


@dataclass
class EnergyVADDetector:
    threshold_db: float = -40.0
    frame_ms: int = 20
    min_speech_duration: float = 0.25
    min_silence_duration: float = 0.1
    noise_tolerance: float = 0.05
    sensitivity: float = 0.5
    preserve_breathing: bool = True
    configured_provider: str = "energy"
    fallback_reason: str | None = None

    @property
    def effective_threshold_db(self) -> float:
        # Defaults (noise_tolerance=0.05, sensitivity=0.5) leave threshold_db
        # exact. Higher noise_tolerance raises the cutoff so steady background
        # noise is treated as non-speech; higher sensitivity lowers the cutoff
        # so quieter speech is preserved (fewer false silence cuts).
        return (
            self.threshold_db
            + max(0.0, self.noise_tolerance - 0.05) * 10.0
            - (self.sensitivity - 0.5) * 10.0
        )

    def detect(self, audio: np.ndarray, sample_rate: int) -> list[tuple[float, float]]:
        if sample_rate <= 0:
            raise ValueError("sample_rate must be positive")
        frame_size = max(1, int(sample_rate * self.frame_ms / 1000))
        cutoff_db = self.effective_threshold_db
        frame_dbs: list[tuple[float, float]] = []
        for i in range(0, len(audio), frame_size):
            chunk = audio[i : i + frame_size]
            if len(chunk) == 0:
                continue
            rms = float(np.sqrt(np.mean(chunk * chunk) + 1e-12))
            db = 20.0 * np.log10(rms + 1e-12)
            frame_dbs.append((i / sample_rate, db))

        if not frame_dbs:
            return []

        is_speech_flags = [db >= cutoff_db for _, db in frame_dbs]
        if self.preserve_breathing:
            # Preserve soft inhales/exhales (within 6 dB below cutoff) immediately
            # adjacent to speech so breath transitions are not clipped.
            breath_floor_db = cutoff_db - 6.0
            extended = list(is_speech_flags)
            for idx, ( _, db) in enumerate(frame_dbs):
                if not is_speech_flags[idx] and db >= breath_floor_db:
                    prev_speech = idx > 0 and is_speech_flags[idx - 1]
                    next_speech = idx + 1 < len(frame_dbs) and is_speech_flags[idx + 1]
                    if prev_speech or next_speech:
                        extended[idx] = True
            is_speech_flags = extended

        segments: list[tuple[float, float]] = []
        start: float | None = None
        total_duration = len(audio) / sample_rate
        for idx, ((frame_start, _), is_speech) in enumerate(zip(frame_dbs, is_speech_flags, strict=False)):
            if is_speech and start is None:
                start = frame_start
            if (not is_speech or idx == len(frame_dbs) - 1) and start is not None:
                end = frame_start + self.frame_ms / 1000.0
                if end - start >= self.min_speech_duration:
                    segments.append((start, min(end, total_duration)))
                start = None

        if start is not None:
            if total_duration - start >= self.min_speech_duration:
                segments.append((start, total_duration))

        # Merge short silence gaps between speech segments
        gap_threshold = max(self.min_silence_duration, 0.18) if self.preserve_breathing else self.min_silence_duration
        merged: list[tuple[float, float]] = []
        for seg in segments:
            if merged and seg[0] - merged[-1][1] <= gap_threshold:
                merged[-1] = (merged[-1][0], max(merged[-1][1], seg[1]))
            else:
                merged.append(seg)
        return merged

    def get_metadata(self) -> dict[str, Any]:
        meta: dict[str, Any] = {
            "provider": "energy",
            "configured_provider": self.configured_provider,
            "threshold_db": self.threshold_db,
            "effective_threshold_db": round(self.effective_threshold_db, 3),
            "min_speech_duration": self.min_speech_duration,
            "noise_tolerance": self.noise_tolerance,
            "sensitivity": self.sensitivity,
            "preserve_breathing": self.preserve_breathing,
        }
        if self.fallback_reason:
            meta["fallback_reason"] = self.fallback_reason
        return meta


@dataclass
class SileroVADDetector:
    threshold: float = 0.5
    min_speech_duration: float = 0.25
    sensitivity: float = 0.5
    configured_provider: str = "silero"
    _model: Any = None
    _actual_provider: str = "silero"
    _fallback_reason: str | None = None

    def _ensure_model(self) -> Any:
        if self._model is not None:
            return self._model
        import torch
        model, _ = torch.hub.load(
            repo_or_dir="snakers4/silero-vad",
            model="silero_vad",
            force_reload=False,
            onnx=True,
        )
        self._model = model
        return self._model

    def detect(self, audio: np.ndarray, sample_rate: int) -> list[tuple[float, float]]:
        try:
            model = self._ensure_model()
            import torch
            tensor = torch.from_numpy(audio).float()
            from silero_vad import get_speech_timestamps
            timestamps = get_speech_timestamps(
                tensor,
                model,
                sampling_rate=sample_rate,
                threshold=self.threshold,
                min_speech_duration_ms=int(self.min_speech_duration * 1000),
            )
            return [(ts["start"] / sample_rate, ts["end"] / sample_rate) for ts in timestamps]
        except Exception as exc:
            logger.warning(f"Silero VAD inference failed, falling back to Energy VAD: {exc}")
            fallback = EnergyVADDetector(min_speech_duration=self.min_speech_duration)
            self._actual_provider = "energy"
            self._fallback_reason = str(exc)
            return fallback.detect(audio, sample_rate)

    def get_metadata(self) -> dict[str, Any]:
        meta: dict[str, Any] = {
            "provider": self._actual_provider,
            "configured_provider": self.configured_provider,
            "threshold": self.threshold,
            "min_speech_duration": self.min_speech_duration,
            "sensitivity": self.sensitivity,
        }
        if self._fallback_reason:
            meta["fallback_reason"] = self._fallback_reason
        return meta


def create_vad_detector(
    threshold_db: float = -40.0,
    min_speech_duration: float = 0.25,
    prefer_silero: bool | None = None,
    vad_provider: str = "auto",
    noise_tolerance: float = 0.05,
    sensitivity: float = 0.5,
    preserve_breathing: bool = True,
) -> VADDetectorProtocol:
    """
    Factory for VAD detector with explicit provider transparency.

    Provider selection (single documented strategy):
    - ``vad_provider="energy"`` (or ``prefer_silero=False``): deterministic Energy VAD.
    - ``vad_provider="silero"``: Silero VAD when installed; otherwise Energy VAD
      with ``fallback_reason`` recorded in metadata.
    - ``vad_provider="auto"`` (default): Silero when installed, else Energy VAD.

    ``sensitivity`` in [0, 1] shifts the speech decision threshold (0.5 is
    neutral, higher keeps quieter speech). It affects detection, not just the
    reported confidence.
    """
    mode = (vad_provider or "auto").strip().lower()
    if prefer_silero is True:
        mode = "silero"
    elif prefer_silero is False and mode == "auto":
        mode = "energy"
    sens = min(1.0, max(0.0, float(sensitivity)))

    fallback_reason: str | None = None
    if mode in ("auto", "silero"):
        if _silero_available():
            silero_threshold = min(
                0.85,
                max(0.25, 0.5 + (noise_tolerance - 0.05) * 0.35 - (sens - 0.5) * 0.3),
            )
            return SileroVADDetector(
                threshold=silero_threshold,
                min_speech_duration=min_speech_duration,
                sensitivity=sens,
                configured_provider=mode,
            )
        if mode == "silero":
            # An explicit request must not silently change the detection
            # algorithm. Only "auto" is allowed to fall back.
            raise EngineUnavailableError(
                "Silero VAD was requested but silero-vad/torch is not installed. "
                "Install the optional Silero dependencies, or set "
                "YENECUT_VAD_PROVIDER=auto (fallback allowed) or 'energy'."
            )
        else:
            logger.info("Silero VAD not installed; using deterministic Energy VAD.")

    return EnergyVADDetector(
        threshold_db=threshold_db,
        min_speech_duration=min_speech_duration,
        noise_tolerance=noise_tolerance,
        sensitivity=sens,
        preserve_breathing=preserve_breathing,
        configured_provider=mode,
        fallback_reason=fallback_reason,
    )
