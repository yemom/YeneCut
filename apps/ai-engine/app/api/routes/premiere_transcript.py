from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.exceptions import ValidationError
from app.core.security import verify_token
from app.engines.subtitles.canonical_pipeline import CanonicalTranscript
from app.schemas.models import (
    PremiereTranscriptCaptionInput,
    PremiereTranscriptRequest,
    TranscriptSegment,
    TranscriptWord,
)

router = APIRouter(dependencies=[Depends(verify_token)])

# BCP-47 language code mapping for Premiere Pro
LANGUAGE_MAP = {
    "am": "am-ET",
    "am-ET": "am-ET",
    "amharic": "am-ET",
    "en": "en-US",
    "en-US": "en-US",
    "en-GB": "en-GB",
    "english": "en-US",
    "auto": "und",
    "unknown": "und",
}


def normalize_language_code(code: str | None) -> str:
    """Normalize a language code to a BCP-47 string.

    - ``None`` or empty → ``"am-ET"``  (YeneCut default: Amharic / Ethiopia)
    - ``"unknown"``     → ``"und"``    (explicitly unknown language)
    - Known codes       → mapped BCP-47 value.
    - Unrecognised codes are returned as-is (pass-through).
    """
    if not code or code.strip() in ("??-??", "??", ""):
        return "am-ET"  # Default to Amharic (Ethiopia) for YeneCut
    normalized = code.strip().lower()
    return LANGUAGE_MAP.get(normalized, code.strip())


def _build_words(caption: PremiereTranscriptCaptionInput, start: float, end: float) -> list[TranscriptWord]:
    """Build word-level entries for a caption.

    Rules (strict — no fabricated data):
    - When the ASR engine supplies word-level timings, use them exactly.
    - When word timings are absent, return an empty list.
      Fabricating timestamps or confidence values is explicitly forbidden
      because Premiere Pro uses word timings for caption alignment; invented
      values would cause mis-timed captions and mislead downstream editors.

    Args:
        caption: Raw caption dict from the request payload.
        start:   Caption-level start time (seconds). Used as a fallback for
                 word.start when a word entry is missing its ``start`` field.
        end:     Caption-level end time (seconds). Used as a fallback for
                 word.end when a word entry is missing its ``end`` field.

    Returns:
        List of ``TranscriptWord`` objects with real timings, or an empty list
        when the ASR engine did not supply word-level data.
    """
    words_input = caption.words
    if not words_input:
        # No word-level data from the ASR engine — do NOT invent timestamps.
        return []

    words: list[TranscriptWord] = []
    for w in words_input:
        w_start = float(w.start) if w.start is not None else start
        w_end = float(w.end) if w.end is not None else end
        # Preserve real ASR confidence; never fabricate a value.
        confidence = float(w.confidence) if w.confidence is not None else None
        words.append(
            TranscriptWord(
                start=w_start,
                end=w_end,
                text=w.text.strip(),
                confidence=confidence,
            )
        )
    return words


@router.post("/captions/premiere-transcript")
def premiere_transcript(request: PremiereTranscriptRequest) -> dict[str, str]:
    language = normalize_language_code(request.language)

    segments: list[TranscriptSegment] = []
    for caption in request.captions:
        start = caption.start
        end = caption.end
        if end < start:
            raise ValidationError(
                f"Caption end ({end}) precedes start ({start}); refusing to build an invalid transcript"
            )
        text = caption.text.replace("\n", " ").strip()
        segments.append(
            TranscriptSegment(
                start=start,
                end=end,
                text=text,
                words=_build_words(caption, start, end),
            )
        )

    transcript = CanonicalTranscript(language=language, segments=segments)
    return {"json": transcript.to_premiere_json(speaker_name="Speaker 1")}
