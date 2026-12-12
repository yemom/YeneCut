from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from app.core.exceptions import EngineUnavailableError, JobCancelledError, ProcessingError
from app.engines.speech.chunking import chunk_time_ranges, merge_segments
from app.schemas.models import TranscriptSegment, TranscriptWord
from app.utils.ffmpeg import (
    extract_audio_chunk_to_wav,
    extract_audio_to_wav,
    probe_audio_duration,
    temp_wav_path,
)


class SpeechRecognizer(Protocol):
    def transcribe(self, audio_path: Path, language: str | None, word_timestamps: bool) -> tuple[str, list[TranscriptSegment]]: ...


class FasterWhisperEngine:
    def __init__(self, model_size: str = "small", device: str = "cpu", compute_type: str = "int8", model_dir: str | None = None):
        self.model_size = model_size
        self.device = device
        self.compute_type = compute_type
        self.model_dir = model_dir
        self._model = None

    def _load(self):
        if self._model is not None:
            return self._model
        try:
            from faster_whisper import WhisperModel
        except Exception as exc:
            raise EngineUnavailableError(
                "faster-whisper is not installed. Install it with: pip install faster-whisper"
            ) from exc
        try:
            self._model = WhisperModel(
                self.model_size,
                device=self.device,
                compute_type=self.compute_type,
                download_root=self.model_dir,
            )
        except Exception as exc:
            raise EngineUnavailableError(f"Could not load Whisper model: {exc}") from exc
        return self._model

    def transcribe(self, audio_path: Path, language: str | None = None, word_timestamps: bool = True) -> tuple[str, list[TranscriptSegment]]:
        model = self._load()
        try:
            segments, info = model.transcribe(
                str(audio_path),
                language=language if language and language != "auto" else None,
                word_timestamps=word_timestamps,
                vad_filter=True,
            )
        except Exception as exc:
            raise EngineUnavailableError(f"Whisper transcription failed: {exc}") from exc
        detected_language = getattr(info, "language", language or "unknown")
        result: list[TranscriptSegment] = []
        for segment in segments:
            words = []
            for word in getattr(segment, "words", None) or []:
                words.append(
                    TranscriptWord(
                        start=float(word.start),
                        end=float(word.end),
                        text=str(word.word).strip(),
                        confidence=getattr(word, "probability", None),
                    )
                )
            result.append(
                TranscriptSegment(
                    start=float(segment.start),
                    end=float(segment.end),
                    text=str(segment.text).strip(),
                    confidence=None,
                    words=words,
                )
            )
        return detected_language, result

    def transcribe_chunked(
        self,
        audio_path: Path,
        language: str | None = None,
        word_timestamps: bool = True,
        chunk_length_seconds: float = 300.0,
        overlap_seconds: float = 10.0,
        total_duration: float | None = None,
        cancel_event: Any = None,
        progress_callback: Callable[[float], None] | None = None,
    ) -> tuple[str, list[TranscriptSegment]]:
        """Transcribe a potentially long audio/video file in overlapping chunks.

        Duration is probed from headers/metadata and each chunk is extracted
        independently to a temporary 16 kHz mono WAV slice so memory stays
        O(chunk_length_seconds) even for 6+ hour recordings.
        """
        if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
            raise JobCancelledError("Transcription cancelled")

        model = self._load()
        duration = total_duration if total_duration is not None else probe_audio_duration(audio_path)

        if duration <= chunk_length_seconds:
            if audio_path.suffix.lower() == ".wav":
                return self.transcribe(audio_path, language, word_timestamps)
            single_wav = temp_wav_path("single")
            try:
                extract_audio_to_wav(audio_path, single_wav, cancel_event=cancel_event)
                return self.transcribe(single_wav, language, word_timestamps)
            finally:
                try:
                    single_wav.unlink(missing_ok=True)
                except Exception:
                    pass

        language_code = language if language and language != "auto" else None
        all_segments: list[TranscriptSegment] = []
        detected_language = language_code or "unknown"
        ranges = chunk_time_ranges(duration, chunk_length_seconds, overlap_seconds)

        for idx, (chunk_start, chunk_end) in enumerate(ranges):
            if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
                raise JobCancelledError("Transcription cancelled")

            chunk_duration = chunk_end - chunk_start
            if chunk_duration <= 0:
                continue

            chunk_path = temp_wav_path("chunk")
            try:
                try:
                    extract_audio_chunk_to_wav(
                        audio_path,
                        chunk_path,
                        start_seconds=chunk_start,
                        duration_seconds=chunk_duration,
                        sample_rate=16000,
                        cancel_event=cancel_event,
                    )
                except JobCancelledError:
                    raise
                except Exception as exc:
                    raise ProcessingError(
                        f"Failed to extract audio chunk {idx + 1}/{len(ranges)} "
                        f"at {chunk_start:.2f}s (+{chunk_duration:.2f}s): {exc}"
                    ) from exc
                segments, info = model.transcribe(
                    str(chunk_path),
                    language=language_code,
                    word_timestamps=word_timestamps,
                    vad_filter=True,
                )
                if detected_language in (None, "unknown", "auto"):
                    detected_language = getattr(info, "language", detected_language) or "unknown"
                for segment in segments:
                    raw_words = getattr(segment, "words", None) or []
                    shifted_words = [
                        TranscriptWord(
                            start=float(w.start) + chunk_start,
                            end=float(w.end) + chunk_start,
                            text=str(w.word).strip(),
                            confidence=getattr(w, "probability", None),
                        )
                        for w in raw_words
                    ]
                    all_segments.append(
                        TranscriptSegment(
                            start=float(segment.start) + chunk_start,
                            end=float(segment.end) + chunk_start,
                            text=str(segment.text).strip(),
                            confidence=None,
                            words=shifted_words,
                        )
                    )
            finally:
                try:
                    chunk_path.unlink(missing_ok=True)
                except Exception:
                    pass

            if progress_callback is not None and ranges:
                progress_callback((idx + 1) / len(ranges))

        merged = merge_segments(all_segments, overlap_seconds)
        return detected_language, merged


def create_recognizer(model_size: str, device: str, compute_type: str, model_dir: str | None = None) -> FasterWhisperEngine:
    return FasterWhisperEngine(model_size=model_size, device=device, compute_type=compute_type, model_dir=model_dir)
