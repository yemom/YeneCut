from __future__ import annotations

import string

from app.schemas.models import TranscriptSegment, TranscriptWord

# Latin punctuation plus Ethiopic (Ge'ez) punctuation marks. Whisper may
# attach a different punctuation mark to the same spoken word in two chunks.
_WORD_PUNCTUATION = set(string.punctuation) | set("።፣፤፥፦፧፨…“”‘’«»–—")


def _normalize_word_text(text: str) -> str:
    """Case-fold and strip surrounding punctuation for overlap comparison."""
    return text.strip().strip("".join(_WORD_PUNCTUATION)).casefold()


def _punctuation_weight(text: str) -> int:
    return sum(1 for ch in text if ch in _WORD_PUNCTUATION)


def chunk_time_ranges(
    duration_seconds: float,
    chunk_length_seconds: float,
    overlap_seconds: float,
) -> list[tuple[float, float]]:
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

    ranges: list[tuple[float, float]] = []
    start = 0.0
    while start < duration_seconds:
        end = min(start + chunk_length_seconds, duration_seconds)
        ranges.append((start, end))
        if end >= duration_seconds:
            break
        start = end - overlap_seconds
    return ranges


def _word_overlaps(a: TranscriptWord, b: TranscriptWord, tolerance_seconds: float = 0.2) -> bool:
    """Return True if two words likely represent the same spoken word.

    Text is compared case-insensitively with surrounding punctuation removed,
    because Whisper often punctuates the same word differently in overlapping
    chunks (e.g. "world," vs "world", or Amharic "ቃል።" vs "ቃል"). Timestamps must
    agree within ``tolerance_seconds`` so genuinely repeated words are kept.
    """
    a_norm = _normalize_word_text(a.text)
    b_norm = _normalize_word_text(b.text)
    if not a_norm or a_norm != b_norm:
        return False
    return abs(a.start - b.start) <= tolerance_seconds and abs(a.end - b.end) <= tolerance_seconds


def _reconcile_overlap_text(left_text: str, right_text: str) -> str:
    """Merge two overlapping segment strings without duplicating shared boundary words."""
    left_tokens = left_text.split()
    right_tokens = right_text.split()
    if not left_tokens:
        return " ".join(right_tokens)
    if not right_tokens:
        return " ".join(left_tokens)

    max_k = min(len(left_tokens), len(right_tokens))
    for k in range(max_k, 0, -1):
        left_tail = [_normalize_word_text(t) for t in left_tokens[-k:]]
        right_head = [_normalize_word_text(t) for t in right_tokens[:k]]
        if left_tail == right_head and all(left_tail):
            return " ".join(left_tokens + right_tokens[k:])

    return " ".join(left_tokens + right_tokens)


def merge_segments(segments: list[TranscriptSegment], overlap_seconds: float) -> list[TranscriptSegment]:
    """Merge overlapping segments and de-duplicate both words and text from overlap zones.

    Segments are sorted by start time. Adjacent/overlapping segments are
    coalesced into a single segment whose word list drops duplicates that
    appear in the overlap region and whose ``text`` is reconstructed from the
    de-duplicated words (or overlap-reconciled when word timestamps are absent).
    """
    if not segments:
        return []

    ordered = sorted(segments, key=lambda s: (s.start, s.end))
    # Word timings from two contexts rarely agree to the millisecond. Scale the
    # match tolerance with the configured overlap, bounded to avoid merging
    # genuinely repeated words.
    word_tolerance = max(0.05, min(0.25, float(overlap_seconds) / 10.0)) if overlap_seconds > 0 else 0.05

    current = TranscriptSegment(
        start=ordered[0].start,
        end=ordered[0].end,
        text=ordered[0].text.strip(),
        confidence=ordered[0].confidence,
        words=list(ordered[0].words),
    )

    merged: list[TranscriptSegment] = []
    for seg in ordered[1:]:
        overlaps = seg.start < current.end - 1e-6 or (
            abs(seg.start - current.start) <= 1e-6 and abs(seg.end - current.end) <= 1e-6
        )
        if overlaps:
            merged_words = list(current.words)
            for word in seg.words:
                duplicate_index = next(
                    (
                        i
                        for i, existing in enumerate(merged_words)
                        if _word_overlaps(word, existing, word_tolerance)
                    ),
                    None,
                )
                if duplicate_index is None:
                    merged_words.append(word)
                else:
                    # Keep the variant carrying the richer punctuation so a
                    # sentence-final "።" or "." is not lost at chunk boundaries.
                    existing = merged_words[duplicate_index]
                    if _punctuation_weight(word.text) > _punctuation_weight(existing.text):
                        merged_words[duplicate_index] = word
            merged_words.sort(key=lambda w: (w.start, w.end))

            if current.words and seg.words and merged_words:
                merged_text = " ".join(w.text.strip() for w in merged_words if w.text.strip())
            else:
                merged_text = _reconcile_overlap_text(current.text, seg.text)

            current = TranscriptSegment(
                start=current.start,
                end=max(current.end, seg.end),
                text=merged_text,
                confidence=current.confidence if current.confidence is not None else seg.confidence,
                words=merged_words,
            )
        else:
            merged.append(current)
            current = TranscriptSegment(
                start=seg.start,
                end=seg.end,
                text=seg.text.strip(),
                confidence=seg.confidence,
                words=list(seg.words),
            )
    merged.append(current)
    return merged
