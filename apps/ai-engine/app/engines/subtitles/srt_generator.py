from __future__ import annotations

import math

from app.schemas.models import CaptionSegment


def format_srt_time(seconds: float) -> str:
    """Format seconds as SRT time, carrying correctly at every boundary."""
    if not math.isfinite(seconds) or seconds < 0:
        seconds = 0.0
    total_millis = int(math.floor(seconds * 1000 + 0.5))  # half-up, deterministic
    hours, remainder = divmod(total_millis, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, millis = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def generate_srt(captions: list[CaptionSegment]) -> str:
    blocks = []
    for index, caption in enumerate(captions, start=1):
        blocks.append(
            f"{index}\n{format_srt_time(caption.start)} --> {format_srt_time(caption.end)}\n{caption.text}\n"
        )
    return "\n".join(blocks).strip() + ("\n" if blocks else "")
