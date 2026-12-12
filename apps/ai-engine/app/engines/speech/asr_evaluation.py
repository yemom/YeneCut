"""Reproducible ASR evaluation for Amharic (and mixed-language) transcripts.

Scoring is intentionally explicit:

* Text is Unicode NFC-normalized, zero-width characters are removed,
  whitespace is collapsed, and Latin letters are case-folded.
* **WER** compares whitespace tokens after stripping *surrounding*
  punctuation. Ge'ez punctuation attached to a word (e.g. ``ነው።``) is treated
  like Latin punctuation for WER, so a missing final period is not counted as
  a word error.
* **CER** compares individual characters with punctuation and word boundaries
  preserved (whitespace removed). Punctuation mistakes therefore count in CER.

No word timestamps are invented: word-timestamp metrics are only reported
when the recognizer actually returned words, and invalid words are reported as
``invalid`` rather than silently dropped.
"""

from __future__ import annotations

import math
import string
import time
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.schemas.models import TranscriptSegment

_ETHIOPIC_PUNCTUATION = "።፣፤፥፦፧፨"
_SURROUNDING_PUNCTUATION = string.punctuation + _ETHIOPIC_PUNCTUATION + "…“”‘’«»–—"


def normalize_text(text: str) -> str:
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("\u200b", "").replace("\ufeff", "")
    return " ".join(text.split()).casefold()


def normalize_words(text: str) -> list[str]:
    """Tokens for WER: surrounding punctuation stripped, empty tokens dropped."""
    words: list[str] = []
    for token in normalize_text(text).split():
        cleaned = token.strip(_SURROUNDING_PUNCTUATION)
        if cleaned:
            words.append(cleaned)
    return words


def normalize_chars(text: str) -> list[str]:
    """Characters for CER: punctuation preserved, whitespace removed."""
    return [ch for ch in normalize_text(text) if not ch.isspace()]


def levenshtein_distance(a: Sequence[str], b: Sequence[str]) -> int:
    if not a:
        return len(b)
    if not b:
        return len(a)
    previous = list(range(len(b) + 1))
    for i, item_a in enumerate(a, start=1):
        current = [i]
        for j, item_b in enumerate(b, start=1):
            cost = 0 if item_a == item_b else 1
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost))
        previous = current
    return previous[-1]


@dataclass
class AggregateMetrics:
    samples: int = 0
    scored_samples: int = 0
    failed_samples: int = 0
    empty_hypotheses: int = 0
    reference_words: int = 0
    word_edits: int = 0
    reference_chars: int = 0
    char_edits: int = 0
    audio_seconds: float = 0.0
    processing_seconds: float = 0.0

    @property
    def wer(self) -> float | None:
        return self.word_edits / self.reference_words if self.reference_words else None

    @property
    def cer(self) -> float | None:
        return self.char_edits / self.reference_chars if self.reference_chars else None

    @property
    def real_time_factor(self) -> float | None:
        return self.processing_seconds / self.audio_seconds if self.audio_seconds > 0 else None

    @property
    def failure_rate(self) -> float:
        return self.failed_samples / self.samples if self.samples else 0.0

    @property
    def empty_transcription_rate(self) -> float:
        return self.empty_hypotheses / self.samples if self.samples else 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "samples": self.samples,
            "scored_samples": self.scored_samples,
            "failed_samples": self.failed_samples,
            "failure_rate": round(self.failure_rate, 4),
            "empty_transcription_rate": round(self.empty_transcription_rate, 4),
            "reference_words": self.reference_words,
            "word_edits": self.word_edits,
            "wer": round(self.wer, 4) if self.wer is not None else None,
            "reference_chars": self.reference_chars,
            "char_edits": self.char_edits,
            "cer": round(self.cer, 4) if self.cer is not None else None,
            "audio_seconds": round(self.audio_seconds, 3),
            "processing_seconds": round(self.processing_seconds, 3),
            "real_time_factor": round(self.real_time_factor, 4) if self.real_time_factor is not None else None,
        }


@dataclass
class SampleEvaluation:
    id: str
    language: str | None = None
    duration_seconds: float | None = None
    processing_seconds: float = 0.0
    wer: float | None = None
    cer: float | None = None
    empty_hypothesis: bool = True
    segment_timestamps: str = "absent"  # present | absent | invalid
    word_timestamps: str = "absent"  # present | absent | invalid
    segments: int = 0
    error: str | None = None
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "language": self.language,
            "duration_seconds": self.duration_seconds,
            "processing_seconds": round(self.processing_seconds, 3),
            "wer": round(self.wer, 4) if self.wer is not None else None,
            "cer": round(self.cer, 4) if self.cer is not None else None,
            "empty_hypothesis": self.empty_hypothesis,
            "segment_timestamps": self.segment_timestamps,
            "word_timestamps": self.word_timestamps,
            "segments": self.segments,
            "error": self.error,
            "notes": self.notes,
        }


TranscribeFn = Callable[[Path, str | None, bool], tuple[str | None, list[TranscriptSegment]]]
DurationFn = Callable[[Path], float]


def _timestamps_status(segments: list[TranscriptSegment], duration: float | None) -> tuple[str, str]:
    if not segments:
        return "absent", "absent"
    tolerance = 0.5
    segment_ok = True
    previous_end = -math.inf
    for segment in segments:
        if not all(math.isfinite(v) for v in (segment.start, segment.end)):
            segment_ok = False
            break
        if segment.start < 0 or segment.end < segment.start or segment.start < previous_end - 1e-6:
            segment_ok = False
            break
        if duration is not None and segment.end > duration + tolerance:
            segment_ok = False
            break
        previous_end = segment.end

    words = [word for segment in segments for word in segment.words]
    if not words:
        return ("present" if segment_ok else "invalid"), "absent"
    words_ok = all(
        math.isfinite(w.start)
        and math.isfinite(w.end)
        and w.start >= 0
        and w.end >= w.start
        and (duration is None or w.end <= duration + tolerance)
        for w in words
    )
    return ("present" if segment_ok else "invalid"), ("present" if words_ok else "invalid")


def evaluate_sample(
    entry: dict[str, Any],
    transcribe: TranscribeFn,
    duration_fn: DurationFn | None = None,
    word_timestamps: bool = True,
) -> tuple[SampleEvaluation, AggregateMetrics]:
    sample_id = str(entry.get("id") or entry.get("audio_path") or "unknown")
    language = entry.get("language")
    result = SampleEvaluation(id=sample_id, language=language)
    aggregate = AggregateMetrics(samples=1)

    audio_path = Path(str(entry.get("audio_path", "")))
    if not audio_path.is_file():
        result.error = f"audio file not found: {audio_path}"
        aggregate.failed_samples = 1
        return result, aggregate

    duration: float | None = entry.get("duration_seconds")
    if duration is None and duration_fn is not None:
        try:
            duration = duration_fn(audio_path)
        except Exception as exc:  # noqa: BLE001 - recorded per sample, not hidden
            result.notes.append(f"duration probe failed: {exc}")
    result.duration_seconds = float(duration) if duration is not None else None

    started = time.perf_counter()
    try:
        _detected_language, segments = transcribe(audio_path, language, word_timestamps)
    except Exception as exc:  # noqa: BLE001 - one bad sample must not abort the benchmark
        result.processing_seconds = time.perf_counter() - started
        result.error = f"{type(exc).__name__}: {exc}"
        aggregate.failed_samples = 1
        aggregate.processing_seconds += result.processing_seconds
        if result.duration_seconds:
            aggregate.audio_seconds += result.duration_seconds
        return result, aggregate

    result.processing_seconds = time.perf_counter() - started
    aggregate.processing_seconds += result.processing_seconds
    if result.duration_seconds:
        aggregate.audio_seconds += result.duration_seconds

    hypothesis = " ".join(segment.text.strip() for segment in segments if segment.text.strip())
    result.segments = len(segments)
    result.empty_hypothesis = not hypothesis.strip()
    if result.empty_hypothesis:
        aggregate.empty_hypotheses += 1

    result.segment_timestamps, result.word_timestamps = _timestamps_status(segments, result.duration_seconds)

    reference = str(entry.get("reference_transcript") or "")
    if reference.strip():
        ref_words = normalize_words(reference)
        hyp_words = normalize_words(hypothesis)
        ref_chars = normalize_chars(reference)
        hyp_chars = normalize_chars(hypothesis)
        word_edits = levenshtein_distance(ref_words, hyp_words)
        char_edits = levenshtein_distance(ref_chars, hyp_chars)

        result.wer = word_edits / len(ref_words) if ref_words else None
        result.cer = char_edits / len(ref_chars) if ref_chars else None
        aggregate.scored_samples = 1
        aggregate.reference_words = len(ref_words)
        aggregate.word_edits = word_edits
        aggregate.reference_chars = len(ref_chars)
        aggregate.char_edits = char_edits
    else:
        result.notes.append("no human-reviewed reference transcript; accuracy not scored")

    return result, aggregate


def _merge(target: AggregateMetrics, source: AggregateMetrics) -> None:
    target.samples += source.samples
    target.scored_samples += source.scored_samples
    target.failed_samples += source.failed_samples
    target.empty_hypotheses += source.empty_hypotheses
    target.reference_words += source.reference_words
    target.word_edits += source.word_edits
    target.reference_chars += source.reference_chars
    target.char_edits += source.char_edits
    target.audio_seconds += source.audio_seconds
    target.processing_seconds += source.processing_seconds


def evaluate_manifest(
    manifest: dict[str, Any],
    transcribe: TranscribeFn,
    *,
    model: dict[str, Any],
    hardware: str,
    duration_fn: DurationFn | None = None,
    word_timestamps: bool = True,
) -> dict[str, Any]:
    samples = manifest.get("samples") or []
    results: list[SampleEvaluation] = []
    aggregate = AggregateMetrics()
    for entry in samples:
        sample_result, sample_aggregate = evaluate_sample(
            entry, transcribe, duration_fn=duration_fn, word_timestamps=word_timestamps
        )
        results.append(sample_result)
        _merge(aggregate, sample_aggregate)

    return {
        "model": model,
        "hardware": hardware,
        "dataset": manifest.get("dataset", {"name": "unspecified", "samples": len(samples)}),
        "accuracy_available": aggregate.scored_samples > 0,
        "aggregate": aggregate.to_dict(),
        "samples": [sample.to_dict() for sample in results],
        "limitations": manifest.get(
            "limitations",
            [
                "WER/CER require human-reviewed reference transcripts.",
                "Word-timestamp accuracy is not scored; only validity/presence is reported.",
                "No accuracy claim is possible for an unscored sample.",
            ],
        ),
    }
