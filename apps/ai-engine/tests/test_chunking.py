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


def test_merge_segments_no_overlap_keeps_all():
    seg1 = TranscriptSegment(start=0.0, end=2.0, text="a b", words=[])
    seg2 = TranscriptSegment(start=2.0, end=4.0, text="c d", words=[])
    merged = merge_segments([seg1, seg2], overlap_seconds=1.0)
    assert [s.text for s in merged] == ["a b", "c d"]


def test_merge_segments_empty():
    assert merge_segments([], 1.0) == []
