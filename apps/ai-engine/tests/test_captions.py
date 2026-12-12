from __future__ import annotations

import os

os.environ.setdefault("YENECUT_ENGINE_TOKEN", "test-token")

import json

from fastapi.testclient import TestClient

from app.engines.speech.amharic_processor import correct_punctuation, detect_duplicate_words, normalize_amharic
from app.engines.subtitles.ass_generator import generate_ass
from app.engines.subtitles.segmenter import segment_transcript
from app.engines.subtitles.srt_generator import generate_srt
from app.engines.subtitles.vtt_generator import generate_vtt
from app.main import app
from app.schemas.models import TranscriptSegment


def test_amharic_unicode_preserved():
    text = "ሰላም ኢትዮጵያ!"
    assert normalize_amharic(text) == text


def test_punctuation_correction():
    assert correct_punctuation("ሰላም  ፣") == "ሰላም ፣"


def test_duplicate_detection():
    assert detect_duplicate_words("ሰላም ሰላም") == ["ሰላም"]


def test_segmentation_and_exports():
    segments = [TranscriptSegment(start=0.0, end=2.5, text="ሰላም ኢትዮጵያ ይህ ሙከራ ነው", words=[])]
    captions = segment_transcript(segments, max_chars_per_line=12, max_lines=2)
    assert len(captions) >= 1
    srt = generate_srt(captions)
    vtt = generate_vtt(captions)
    ass = generate_ass(captions)
    assert " --> " in srt
    assert srt.strip().splitlines()[0].isdigit()
    assert vtt.startswith("WEBVTT")
    assert "[Script Info]" in ass


def test_premiere_transcript_language_and_confidence():
    """Verify Premiere transcript outputs valid BCP-47 and does not fabricate 1.0 confidence."""
    client = TestClient(app)
    headers = {"X-YeneCut-Token": "test-token"}
    payload = {
        "captions": [
            {"start": 0.0, "end": 2.0, "text": "ሰላም ኢትዮጵያ"}
        ],
        "language": "am"
    }
    response = client.post("/api/v1/captions/premiere-transcript", json=payload, headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert "json" in data
    transcript = json.loads(data["json"])
    assert transcript["language"] == "am-ET"
    assert transcript["language"] != "??-??"
    for seg in transcript["segments"]:
        assert seg["language"] == "am-ET"
        for word in seg.get("words", []):
            # Real ASR words should not have fabricated confidence 1.0
            assert word.get("confidence") != 1.0


def test_premiere_transcript_rejects_malformed_payloads():
    """Malformed input must produce 4xx validation errors, never a 500."""
    client = TestClient(app)
    headers = {"X-YeneCut-Token": "test-token"}
    url = "/api/v1/captions/premiere-transcript"

    # Wrong type -> Pydantic 422
    resp = client.post(url, json={"captions": [{"start": "abc", "end": 2.0, "text": "x"}]}, headers=headers)
    assert resp.status_code == 422

    # Negative timestamp -> Pydantic 422
    resp = client.post(url, json={"captions": [{"start": -1.0, "end": 2.0, "text": "x"}]}, headers=headers)
    assert resp.status_code == 422

    # Inverted duration -> domain 400
    resp = client.post(url, json={"captions": [{"start": 5.0, "end": 2.0, "text": "x"}]}, headers=headers)
    assert resp.status_code == 400
    assert resp.json()["error"] == "validation_error"


# ─── New tests for M9 word-timing remediation ─────────────────────────────────

def _post_transcript(payload: dict) -> dict:
    client = TestClient(app)
    headers = {"X-YeneCut-Token": "test-token"}
    response = client.post("/api/v1/captions/premiere-transcript", json=payload, headers=headers)
    assert response.status_code == 200
    return json.loads(response.json()["json"])


def test_missing_word_timings_returns_empty_words():
    """When ASR supplies no word-level data, the output must have zero words (no fabrication)."""
    transcript = _post_transcript({
        "captions": [{"start": 0.0, "end": 3.0, "text": "ሰላም ኢትዮጵያ"}],
        "language": "am",
    })
    for seg in transcript["segments"]:
        words = seg.get("words", [])
        assert words == [], (
            f"Expected empty words list when ASR provides no word timings, got: {words}"
        )


def test_actual_word_timings_are_preserved():
    """Real ASR word timings must be passed through unchanged."""
    payload = {
        "captions": [
            {
                "start": 1.0,
                "end": 4.0,
                "text": "ሰላም ኢትዮጵያ",
                "words": [
                    {"start": 1.0, "end": 2.0, "text": "ሰላም"},
                    {"start": 2.1, "end": 4.0, "text": "ኢትዮጵያ"},
                ],
            }
        ],
        "language": "am",
    }
    transcript = _post_transcript(payload)
    all_words = [w for seg in transcript["segments"] for w in seg.get("words", [])]
    assert len(all_words) == 2, f"Expected 2 words, got {len(all_words)}"
    assert abs(all_words[0]["start"] - 1.0) < 0.01
    assert abs(all_words[0]["duration"] - 1.0) < 0.01  # end (2.0) - start (1.0) = 1.0
    assert abs(all_words[1]["start"] - 2.1) < 0.01
    assert abs(all_words[1]["duration"] - 1.9) < 0.01  # end (4.0) - start (2.1) = 1.9


def test_actual_confidence_values_are_preserved():
    """Real ASR confidence scores must be passed through; None must remain None."""
    payload = {
        "captions": [
            {
                "start": 0.0,
                "end": 3.0,
                "text": "ሰላም ኢትዮጵያ",
                "words": [
                    {"start": 0.0, "end": 1.5, "text": "ሰላም", "confidence": 0.92},
                    {"start": 1.6, "end": 3.0, "text": "ኢትዮጵያ"},  # no confidence
                ],
            }
        ],
        "language": "am",
    }
    transcript = _post_transcript(payload)
    all_words = [w for seg in transcript["segments"] for w in seg.get("words", [])]
    assert len(all_words) == 2
    assert abs(all_words[0]["confidence"] - 0.92) < 0.001, "Real confidence must be preserved"
    # Second word has no confidence — must be null/None, not fabricated
    assert all_words[1].get("confidence") is None, (
        f"Expected None confidence for word without ASR confidence, got: {all_words[1].get('confidence')}"
    )


def test_unknown_language_maps_to_und():
    """Explicit 'unknown' language must map to 'und', not 'am-ET'."""
    transcript = _post_transcript({
        "captions": [{"start": 0.0, "end": 1.0, "text": "Hello"}],
        "language": "unknown",
    })
    assert transcript["language"] == "und", (
        f"'unknown' language must map to 'und', got: {transcript['language']}"
    )


def test_amharic_language_maps_to_am_et():
    """'am', 'am-ET', 'amharic' and None must all resolve to 'am-ET'."""
    for code in ("am", "am-ET", "amharic", None):
        transcript = _post_transcript({
            "captions": [{"start": 0.0, "end": 1.0, "text": "ሰላም"}],
            "language": code,
        })
        assert transcript["language"] == "am-ET", (
            f"Language code {code!r} should map to 'am-ET', got: {transcript['language']}"
        )


def test_no_fabricated_word_timestamps_when_words_absent():
    """Words list must be empty — not evenly-spaced synthetic tokens — when ASR has no word data."""
    payload = {
        "captions": [
            {"start": 0.0, "end": 10.0, "text": "ሰላም ኢትዮጵያ አዲስ አበባ"},
        ],
        "language": "am",
    }
    transcript = _post_transcript(payload)
    for seg in transcript["segments"]:
        words = seg.get("words", [])
        # If words were fabricated they would be evenly spaced (step = 10/4 = 2.5s each)
        assert words == [], (
            "No word timings should be fabricated when ASR did not supply word data. "
            f"Got {len(words)} fabricated words: {words}"
        )
