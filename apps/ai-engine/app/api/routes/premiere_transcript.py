from __future__ import annotations

import uuid
from typing import Any

from app.core.security import verify_token
from app.engines.subtitles.canonical_pipeline import CanonicalTranscript
from app.schemas.models import TranscriptSegment, TranscriptWord
from fastapi import APIRouter, Depends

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
    if not code or code.strip() in ("??-??", "??", "unknown", ""):
        return "am-ET"  # Default to Amharic (Ethiopia) for YeneCut
    normalized = code.strip().lower()
    return LANGUAGE_MAP.get(normalized, code.strip())


def _build_words(caption: dict, start: float, end: float) -> list[TranscriptWord]:
    """Build word-level timings for a caption.

    Uses real word timings when the engine supplied them; otherwise splits the
    caption text into tokens and distributes the segment duration evenly.
    """
    words: list[TranscriptWord] = []
    words_input = caption.get("words", [])
    if words_input:
        for idx, w in enumerate(words_input):
            w_start = float(w.get("start", start))
            w_end = float(w.get("end", end))
            word_obj = TranscriptWord(
                start=w_start,
                end=w_end,
                text=str(w.get("text", "")).strip(),
                confidence=float(w["confidence"])
                if w.get("confidence") is not None
                else None,
            )
            words.append(word_obj)
    else:
        tokens = text.split() if (text := str(caption.get("text", "")).strip()) else []
        if tokens:
            step = (end - start) / len(tokens)
            for index, token in enumerate(tokens):
                words.append(
                    TranscriptWord(
                        start=start + index * step,
                        end=start + (index + 1) * step,
                        text=token,
                    )
                )
    return words


@router.post("/captions/premiere-transcript")
def premiere_transcript(payload: dict) -> dict[str, str]:
    captions = payload.get("captions", [])
    language = normalize_language_code(payload.get("language"))

    segments: list[TranscriptSegment] = []
    for caption in captions:
        start = float(caption.get("start", 0.0))
        end = float(caption.get("end", 0.0))
        text = str(caption.get("text", "")).replace("\n", " ").strip()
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
