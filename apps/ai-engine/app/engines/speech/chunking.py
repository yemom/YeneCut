from __future__ import annotations

from typing import List, Tuple

from app.schemas.models import TranscriptSegment, TranscriptWord


def chunk_time_ranges(
    duration_seconds: float,
    chunk_length_seconds: float,
    overlap_seconds: float,
) -> List[Tuple[float, float]]:
    """Split ``[0, duration_seconds]`` into overlapping chunks.

    Each chunk covers ``[start, end]``. Adjacent chunks overlap by
    ``overlap_seconds`` so that speech falling on a boundary is captured by
    at least one chunk. The final chunk is shortened to end exactly at
    ``duration_seconds``.

    Raises:
        ValueError: if ``chunk_length_seconds`` is not positive or
            ``overlap_seconds`` is negative or not smaller than
            ``chunk_length_seconds``.
    """
    if duration_seconds <= 0:
        return []
    if chunk_length_seconds <= 0:
        raise ValueError("chunk_length_seconds must be positive")
    if overlap_seconds < 0:
        raise ValueError("overlap_seconds must be non-negative")
    if overlap_seconds >= chunk_length_seconds:
        raise ValueError("overlap_seconds must be smaller than chunk_length_seconds")

    ranges: List[Tuple[float, float]] = []
    start = 0.0
    while start < duration_seconds:
        end = min(start + chunk_length_seconds, duration_seconds)
        ranges.append((start, end))
        if end >= duration_seconds:
            break
        start = end - overlap_seconds
    return ranges


def _word_overlaps(a: TranscriptWord, b: TranscriptWord, tolerance_seconds: float = 0.05) -> bool:
    """Return True if two words likely represent the same spoken word.

    Two words match when their text is identical (case-insensitive) and their
    timestamps agree within ``tolerance_seconds``. This is used to de-duplicate
    words that fall inside the overlap region between adjacent chunks.
    """
    if a.text.strip().lower() != b.text.strip().lower():
        return False
    return abs(a.start - b.start) <= tolerance_seconds and abs(a.end - b.end) <= tolerance_seconds


def merge_segments(segments: List[TranscriptSegment], overlap_seconds: float) -> List[TranscriptSegment]:
    """Merge overlapping segments and de-duplicate words from overlap zones.

    Segments are sorted by start time. Adjacent/overlapping segments are
    coalesced into a single segment whose text is the concatenation of the
    underlying text and whose word list drops duplicates that appear in the
    overlap region.
    """
    if not segments:
        return []

    ordered = sorted(segments, key=lambda s: (s.start, s.end))

    current = TranscriptSegment(
        start=ordered[0].start,
        end=ordered[0].end,
        text=ordered[0].text,
        confidence=ordered[0].confidence,
        words=list(ordered[0].words),
    )

    merged: List[TranscriptSegment] = []
    for seg in ordered[1:]:
        if seg.start < current.end - 1e-6:
            # Overlaps the current segment: extend it and append any words
            # from ``seg`` that are not already represented (by text + time).
            merged_words = list(current.words)
            for word in seg.words:
                if not any(_word_overlaps(word, existing) for existing in merged_words):
                    merged_words.append(word)
            merged_words.sort(key=lambda w: (w.start, w.end))
            current = TranscriptSegment(
                start=current.start,
                end=max(current.end, seg.end),
                text=(current.text + " " + seg.text).strip(),
                confidence=current.confidence if current.confidence is not None else seg.confidence,
                words=merged_words,
            )
        else:
            merged.append(current)
            current = TranscriptSegment(
                start=seg.start,
                end=seg.end,
                text=seg.text,
                confidence=seg.confidence,
                words=list(seg.words),
            )
    merged.append(current)
    return merged
