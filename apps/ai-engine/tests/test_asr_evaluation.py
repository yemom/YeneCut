from __future__ import annotations

from pathlib import Path

import pytest

from app.engines.speech.asr_evaluation import (
    evaluate_manifest,
    evaluate_sample,
    levenshtein_distance,
    normalize_chars,
    normalize_text,
    normalize_words,
)
from app.schemas.models import TranscriptSegment, TranscriptWord


def test_normalization_preserves_geez_and_handles_latin_case():
    assert normalize_text("  ሰላም\u200b   ዓለም  ") == "ሰላም ዓለም"
    assert normalize_words("ሰላም፣ ዓለም።") == ["ሰላም", "ዓለም"]
    assert normalize_words("Hello, WORLD!") == ["hello", "world"]
    # CER keeps punctuation (it is part of recognition quality) but drops spaces.
    assert normalize_chars("ሰላም። ዓለም") == list("ሰላም።ዓለም")


def test_levenshtein_distance():
    assert levenshtein_distance([], []) == 0
    assert levenshtein_distance(["a"], []) == 1
    assert levenshtein_distance(["a", "b"], ["a", "c"]) == 1
    assert levenshtein_distance(list("ኢትዮጵያ"), list("ኢትዮጲያ")) == 1


def _segments(text: str, words: list[TranscriptWord] | None = None) -> list[TranscriptSegment]:
    return [TranscriptSegment(start=0.0, end=2.0, text=text, words=words or [])]


def test_evaluate_sample_computes_wer_cer_and_timestamps(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    entry = {
        "id": "am-1",
        "audio_path": str(audio),
        "language": "am",
        "duration_seconds": 2.0,
        "reference_transcript": "ሰላም ዓለም።",
    }
    words = [TranscriptWord(start=0.0, end=1.0, text="ሰላም")]
    result, aggregate = evaluate_sample(
        entry, lambda *_args: ("am", _segments("ሰላም ዓለም", words)), word_timestamps=True
    )

    assert result.error is None
    assert result.wer == pytest.approx(0.0)  # punctuation difference is not a word error
    assert result.cer is not None and result.cer > 0  # missing ። counts for CER
    assert result.segment_timestamps == "present"
    assert result.word_timestamps == "present"
    assert aggregate.reference_words == 2


def test_evaluate_sample_reports_absent_word_timestamps_without_inventing_them(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    entry = {"id": "x", "audio_path": str(audio), "reference_transcript": "hello world"}
    result, _ = evaluate_sample(entry, lambda *_args: ("en", _segments("hello world")))
    assert result.word_timestamps == "absent"


def test_evaluate_sample_marks_invalid_timestamps(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    entry = {"id": "x", "audio_path": str(audio), "duration_seconds": 2.0}
    bad = [TranscriptSegment(start=5.0, end=3.0, text="bad")]
    result, _ = evaluate_sample(entry, lambda *_args: ("am", bad))
    assert result.segment_timestamps == "invalid"


def test_evaluate_sample_records_failure_without_aborting(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    entry = {"id": "broken", "audio_path": str(audio)}

    def explode(*_args):
        raise RuntimeError("model unavailable")

    result, aggregate = evaluate_sample(entry, explode)
    assert result.error is not None and "model unavailable" in result.error
    assert aggregate.failed_samples == 1
    assert aggregate.wer is None


def test_evaluate_sample_without_reference_is_not_scored(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    result, aggregate = evaluate_sample(
        {"id": "noref", "audio_path": str(audio)}, lambda *_args: ("am", _segments("ሰላም"))
    )
    assert result.wer is None
    assert result.cer is None
    assert aggregate.scored_samples == 0
    assert any("no human-reviewed reference" in note for note in result.notes)


def test_manifest_aggregate_wer_is_weighted_by_reference_words(tmp_path: Path):
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"RIFF")
    manifest = {
        "dataset": {"name": "unit", "samples": 2},
        "samples": [
            {
                "id": "a",
                "audio_path": str(audio),
                "duration_seconds": 1.0,
                "reference_transcript": "one two three four",
            },
            {
                "id": "b",
                "audio_path": str(audio),
                "duration_seconds": 1.0,
                "reference_transcript": "five",
            },
        ],
    }

    # First sample perfect (4 words), second has 1 substitution (1 word):
    # weighted WER = 1/5, not the mean of 0.0 and 1.0.
    calls = {"n": 0}

    def fake(_path, _language, _word_timestamps):
        calls["n"] += 1
        return ("en", _segments("one two three four")) if calls["n"] == 1 else ("en", _segments("six"))

    report = evaluate_manifest(
        manifest,
        fake,
        model={"name": "fake", "configuration": {}},
        hardware="unit-test",
    )
    assert report["accuracy_available"] is True
    assert report["aggregate"]["wer"] == pytest.approx(0.2)
    assert report["aggregate"]["samples"] == 2
