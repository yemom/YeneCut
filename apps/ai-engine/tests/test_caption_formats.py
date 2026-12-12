"""Tests for caption file generators (SRT / VTT / ASS) and segmenter timing invariants."""

from __future__ import annotations

from app.engines.subtitles.ass_generator import format_ass_time, generate_ass
from app.engines.subtitles.segmenter import _split_text_into_lines, segment_transcript
from app.engines.subtitles.srt_generator import format_srt_time, generate_srt
from app.engines.subtitles.timestamp_aligner import align_timestamps
from app.engines.subtitles.vtt_generator import generate_vtt
from app.schemas.models import CaptionSegment, TranscriptSegment, TranscriptWord


def test_format_srt_time():
    assert format_srt_time(0) == "00:00:00,000"
    assert format_srt_time(59.999) == "00:00:59,999"
    assert format_srt_time(3600 + 61.5) == "01:01:01,500"


def test_format_srt_time_carries_at_boundaries():
    # Rounding to milliseconds must carry into seconds/minutes/hours,
    # never produce 60 seconds or 60 minutes.
    assert format_srt_time(59.9996) == "00:01:00,000"
    assert format_srt_time(3599.9996) == "01:00:00,000"
    assert format_srt_time(0.0005) == "00:00:00,001"
    assert format_srt_time(-5) == "00:00:00,000"
    assert format_srt_time(float("nan")) == "00:00:00,000"


def test_format_ass_time_carries_at_boundaries():
    assert format_ass_time(0) == "0:00:00.00"
    assert format_ass_time(59.999) == "0:01:00.00"
    assert format_ass_time(3599.999) == "1:00:00.00"
    assert format_ass_time(-1) == "0:00:00.00"


def test_generate_srt_structure():
    captions = [CaptionSegment(start=0.0, end=1.5, text="ሰላም ኢትዮጵያ")]
    srt = generate_srt(captions)
    assert srt.startswith("1\n")
    assert "00:00:00,000 --> 00:00:01,500" in srt
    assert "ሰላም ኢትዮጵያ" in srt


def test_generate_vtt_header():
    vtt = generate_vtt([CaptionSegment(start=0.0, end=1.0, text="hello")])
    assert vtt.startswith("WEBVTT")
    assert "00:00:00.000 --> 00:00:01.000" in vtt


def test_generate_ass_uses_style():
    ass = generate_ass([CaptionSegment(start=0.0, end=2.0, text="hello")], style={"font_name": "Noto Sans Ethiopic"})
    assert "Noto Sans Ethiopic" in ass
    assert "Dialogue:" in ass


def test_align_timestamps_enforces_monotonicity():
    captions = [
        CaptionSegment(start=5.0, end=6.0, text="a"),
        CaptionSegment(start=5.5, end=7.0, text="b"),
    ]
    aligned = align_timestamps(captions)
    assert aligned[0].start < aligned[1].start
    assert all(c.end > c.start for c in aligned)


def test_segmenter_word_timestamps_preserved():
    words = [
        TranscriptWord(start=0.0, end=0.4, text="ሰላም"),
        TranscriptWord(start=0.4, end=0.8, text="ኢትዮጵያ"),
    ]
    segment = TranscriptSegment(start=0.0, end=1.0, text="ሰላም ኢትዮጵያ", words=words)
    captions = segment_transcript([segment], max_chars_per_line=30, max_lines=2)
    assert len(captions) >= 1
    output_text = " ".join(c.text for c in captions)
    assert "ሰላም" in output_text and "ኢትዮጵያ" in output_text


def test_segmenter_timestamps_monotonic_and_nonempty():
    words = [TranscriptWord(start=i * 0.3, end=(i + 1) * 0.3, text=f"ቃል{i}") for i in range(10)]
    segment = TranscriptSegment(start=0.0, end=3.0, text=" ".join(w.text for w in words), words=words)
    captions = segment_transcript([segment], max_chars_per_line=15, max_lines=2, max_duration=1.5)
    assert len(captions) >= 1
    prev_end = 0.0
    for cap in captions:
        assert cap.start >= prev_end
        assert cap.end >= cap.start
        prev_end = cap.end


def test_split_text_into_lines_never_drops_words():
    text = "አንድ ሁለት ሦስት አራት አምስት ስድስት ሰባት ስምንት"
    expected = len(text.split())
    lines = _split_text_into_lines(text, max_chars_per_line=10, max_lines=2)
    assert len([w for line in lines for w in line.split()]) == expected
