from __future__ import annotations

import pytest

from app.engines.speech.chunking import chunk_time_ranges, merge_segments
from app.schemas.models import TranscriptSegment, TranscriptWord


def test_chunk_time_ranges_single_chunk():
    ranges = chunk_time_ranges(10.0, 300.0, 10.0)
    assert ranges == [(0.0, 10.0)]


def test_chunk_time_ranges_exact_boundary():
    ranges = chunk_time_ranges(300.0, 300.0, 10.0)
    assert ranges == [(0.0, 300.0)]


def test_chunk_time_ranges_with_overlap():
    ranges = chunk_time_ranges(100.0, 40.0, 5.0)
    # chunk 1: [0, 40]; chunk 2: [35, 75]; chunk 3: [70, 100]
    assert ranges == [(0.0, 40.0), (35.0, 75.0), (70.0, 100.0)]
    # Every range covers some positive-length window.
    for start, end in ranges:
        assert end > start


def test_chunk_time_ranges_no_overlap():
    ranges = chunk_time_ranges(100.0, 40.0, 0.0)
    assert ranges == [(0.0, 40.0), (40.0, 80.0), (80.0, 100.0)]


def test_chunk_time_ranges_zero_duration():
    assert chunk_time_ranges(0.0, 40.0, 5.0) == []


def test_chunk_time_ranges_invalid_args():
    with pytest.raises(ValueError):
        chunk_time_ranges(10.0, 0.0, 5.0)  # chunk_length must be positive
    with pytest.raises(ValueError):
        chunk_time_ranges(10.0, 40.0, -1.0)  # overlap must be non-negative
    with pytest.raises(ValueError):
        chunk_time_ranges(10.0, 40.0, 40.0)  # overlap must be smaller than chunk


def test_merge_segments_dedupes_overlap_words():
    # Two segments that truly overlap in time: the second chunk re-detected
    # 'world' in the overlap zone with the same text/timestamps, so it must
    # be de-duplicated rather than emitted twice.
    seg1 = TranscriptSegment(
        start=0.0,
        end=3.0,
        text="hello world foo",
        words=[
            TranscriptWord(start=0.0, end=0.5, text="hello"),
            TranscriptWord(start=2.0, end=2.5, text="world"),
            TranscriptWord(start=2.5, end=3.0, text="foo"),
        ],
    )
    seg2 = TranscriptSegment(
        start=2.5,
        end=5.0,
        text="world bar",
        words=[
            TranscriptWord(start=2.0, end=2.5, text="world"),  # duplicate -> dropped
            TranscriptWord(start=4.0, end=4.5, text="bar"),    # new -> kept
        ],
    )
    merged = merge_segments([seg2, seg1], overlap_seconds=1.0)
    assert len(merged) == 1
    assert merged[0].start == 0.0
    assert merged[0].end == 5.0
    texts = [w.text for w in merged[0].words]
    assert texts.count("world") == 1
    assert "foo" in texts
    assert "bar" in texts
    assert texts == ["hello", "world", "foo", "bar"]
    assert merged[0].text == "hello world foo bar"


def test_merge_segments_dedupes_amharic_overlap_text_and_words():
    seg1 = TranscriptSegment(
        start=0.0,
        end=4.0,
        text="ሰላም እንደምን አለህ",
        words=[
            TranscriptWord(start=0.0, end=1.0, text="ሰላም", confidence=0.95),
            TranscriptWord(start=1.2, end=2.5, text="እንደምን", confidence=0.92),
            TranscriptWord(start=2.6, end=3.8, text="አለህ", confidence=0.90),
        ],
    )
    seg2 = TranscriptSegment(
        start=2.6,
        end=6.0,
        text="አለህ ዛሬ።",
        words=[
            TranscriptWord(start=2.6, end=3.8, text="አለህ", confidence=0.91),
            TranscriptWord(start=4.0, end=5.5, text="ዛሬ።", confidence=0.96),
        ],
    )
    merged = merge_segments([seg1, seg2], overlap_seconds=2.0)
    assert len(merged) == 1
    assert merged[0].text == "ሰላም እንደምን አለህ ዛሬ።"
    assert [w.text for w in merged[0].words] == ["ሰላም", "እንደምን", "አለህ", "ዛሬ።"]


def test_merge_segments_reconciles_overlap_text_without_words():
    seg1 = TranscriptSegment(start=0.0, end=5.0, text="hello world today", words=[])
    seg2 = TranscriptSegment(start=4.0, end=8.0, text="world today is good", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=2.0)
    assert len(merged) == 1
    assert merged[0].text == "hello world today is good"


def test_merge_segments_text_reconciliation_is_punctuation_aware_without_words():
    # The overlap word carries a comma in one chunk and none in the other.
    seg1 = TranscriptSegment(start=0.0, end=5.0, text="hello world,", words=[])
    seg2 = TranscriptSegment(start=4.0, end=8.0, text="world today", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=2.0)
    assert merged[0].text == "hello world, today"


def test_merge_segments_text_reconciliation_preserves_amharic_punctuation():
    seg1 = TranscriptSegment(start=0.0, end=5.0, text="ሰላም ነው።", words=[])
    seg2 = TranscriptSegment(start=4.0, end=8.0, text="ነው ዛሬ", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=2.0)
    assert merged[0].text == "ሰላም ነው። ዛሬ"


def test_merge_segments_no_overlap_keeps_all():
    seg1 = TranscriptSegment(start=0.0, end=2.0, text="a b", words=[])
    seg2 = TranscriptSegment(start=2.0, end=4.0, text="c d", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=1.0)
    assert [s.text for s in merged] == ["a b", "c d"]


def test_merge_segments_empty():
    assert merge_segments([], 1.0) == []


def test_merge_segments_dedupes_same_word_with_different_punctuation():
    seg1 = TranscriptSegment(
        start=0.0,
        end=3.0,
        text="hello world",
        words=[
            TranscriptWord(start=0.0, end=0.5, text="hello"),
            TranscriptWord(start=2.0, end=2.5, text="world"),
        ],
    )
    seg2 = TranscriptSegment(
        start=2.4,
        end=5.0,
        text="world, again",
        words=[
            # Same spoken word, slightly different timing and punctuation.
            TranscriptWord(start=2.02, end=2.48, text="world,"),
            TranscriptWord(start=4.0, end=4.5, text="again"),
        ],
    )
    merged = merge_segments([seg1, seg2], overlap_seconds=1.0)
    assert len(merged) == 1
    texts = [w.text for w in merged[0].words]
    assert sum(1 for t in texts if t.strip(".,") == "world") == 1
    assert "again" in texts


def test_merge_segments_amharic_punctuation_variant_is_not_duplicated():
    seg1 = TranscriptSegment(
        start=0.0,
        end=2.0,
        text="ሰላም ነው",
        words=[
            TranscriptWord(start=0.0, end=0.6, text="ሰላም"),
            TranscriptWord(start=1.2, end=2.0, text="ነው"),
        ],
    )
    seg2 = TranscriptSegment(
        start=1.9,
        end=4.0,
        text="ነው። ዛሬ",
        words=[
            TranscriptWord(start=1.22, end=1.98, text="ነው።"),
            TranscriptWord(start=3.0, end=3.8, text="ዛሬ"),
        ],
    )
    merged = merge_segments([seg1, seg2], overlap_seconds=1.0)
    assert len(merged) == 1
    texts = [w.text for w in merged[0].words]
    assert sum(1 for t in texts if t.strip("።") == "ነው") == 1
    assert "ዛሬ" in texts


def test_merge_segments_mixed_amharic_english_and_out_of_order_words():
    seg1 = TranscriptSegment(
        start=0.0,
        end=3.0,
        text="ሰላም hello",
        words=[
            TranscriptWord(start=1.0, end=1.5, text="hello"),
            TranscriptWord(start=0.0, end=0.8, text="ሰላም"),  # out of order
        ],
    )
    seg2 = TranscriptSegment(
        start=2.8,
        end=5.0,
        text="hello world",
        words=[
            TranscriptWord(start=3.0, end=3.5, text="world"),
            TranscriptWord(start=1.01, end=1.49, text="hello"),  # duplicate
        ],
    )
    merged = merge_segments([seg1, seg2], overlap_seconds=1.0)
    assert len(merged) == 1
    assert [w.text for w in merged[0].words] == ["ሰላም", "hello", "world"]
    assert merged[0].start == 0.0
    assert merged[0].end == 5.0


def test_merge_segments_missing_word_timings_on_one_side_reconciles_text():
    seg1 = TranscriptSegment(
        start=0.0,
        end=5.0,
        text="hello world today",
        words=[TranscriptWord(start=0.0, end=0.5, text="hello")],
    )
    seg2 = TranscriptSegment(start=4.0, end=8.0, text="today is good", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=2.0)
    assert len(merged) == 1
    assert merged[0].text == "hello world today is good"
