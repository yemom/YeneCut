from __future__ import annotations

from pathlib import Path
from typing import Protocol

import numpy as np
from scipy.io import wavfile

from app.core.exceptions import EngineUnavailableError
from app.engines.audio.audio_loader import load_wav
from app.engines.speech.chunking import chunk_time_ranges, merge_segments
from app.schemas.models import TranscriptSegment, TranscriptWord
from app.utils.ffmpeg import temp_wav_path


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
    ) -> tuple[str, list[TranscriptSegment]]:
        """Transcribe a potentially long audio file in overlapping chunks.

        The audio is split into chunks of ``chunk_length_seconds`` with
        ``overlap_seconds`` of overlap between adjacent chunks. Each chunk is
        transcribed independently and its timestamps are shifted back to the
        original audio timeline. Overlapping words are de-duplicated so that a
        word captured by two neighboring chunks is emitted only once.

        For audio shorter than ``chunk_length_seconds`` this delegates to
        :meth:`transcribe`.
        """
        model = self._load()
        audio = load_wav(audio_path)
        duration = audio.duration

        if duration <= chunk_length_seconds:
            return self.transcribe(audio_path, language, word_timestamps)

        language_code = language if language and language != "auto" else None
        all_segments: list[TranscriptSegment] = []
        detected_language = language_code or "unknown"

        for chunk_start, chunk_end in chunk_time_ranges(duration, chunk_length_seconds, overlap_seconds):
            start_sample = int(chunk_start * audio.sample_rate)
            end_sample = int(chunk_end * audio.sample_rate)
            chunk_samples = audio.samples[start_sample:end_sample]
            if len(chunk_samples) == 0:
                continue

            chunk_path = temp_wav_path("chunk")
            try:
                wavfile.write(
                    chunk_path,
                    audio.sample_rate,
                    (np.clip(chunk_samples, -1.0, 1.0) * 32767).astype(np.int16),
                )
                segments, info = model.transcribe(
                    str(chunk_path),
                    language=language_code,
                    word_timestamps=word_timestamps,
                    vad_filter=True,
                )
                if detected_language in (None, "unknown", "auto"):
                    detected_language = getattr(info, "language", detected_language) or "unknown"
                for segment in segments:
                    segment.start += chunk_start
                    segment.end += chunk_start
                    for word in (segment.words or []):
                        word.start += chunk_start
                        word.end += chunk_start
                    all_segments.append(
                        TranscriptSegment(
                            start=segment.start,
                            end=segment.end,
                            text=segment.text.strip(),
                            confidence=None,
                            words=[
                                TranscriptWord(
                                    start=w.start,
                                    end=w.end,
                                    text=w.word.strip(),
                                    confidence=getattr(w, "probability", None),
                                )
                                for w in segment.words
                            ],
                        )
                    )
            finally:
                try:
                    chunk_path.unlink(missing_ok=True)
                except Exception:
                    pass

        merged = merge_segments(all_segments, overlap_seconds)
        return detected_language, merged


def create_recognizer(model_size: str, device: str, compute_type: str, model_dir: str | None = None) -> FasterWhisperEngine:
    return FasterWhisperEngine(model_size=model_size, device=device, compute_type=compute_type, model_dir=model_dir)
