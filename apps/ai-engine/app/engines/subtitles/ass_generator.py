from __future__ import annotations

import math

from app.schemas.models import CaptionSegment


def format_ass_time(seconds: float) -> str:
    """Format seconds as ASS time (centisecond precision) with correct carries."""
    if not math.isfinite(seconds) or seconds < 0:
        seconds = 0.0
    total_centis = int(math.floor(seconds * 100 + 0.5))  # half-up, deterministic
    hours, remainder = divmod(total_centis, 360_000)
    minutes, remainder = divmod(remainder, 6_000)
    secs, centis = divmod(remainder, 100)
    return f"{hours:d}:{minutes:02d}:{secs:02d}.{centis:02d}"


def generate_ass(captions: list[CaptionSegment], style: dict | None = None) -> str:
    style = style or {}
    font_name = style.get("font_name", "Noto Sans Ethiopic")
    font_size = style.get("font_size", 48)
    primary = style.get("primary_color", "&H00FFFFFF")
    outline = style.get("outline_color", "&H00000000")
    header = f"""[Script Info]
Title: YeneCut AI Captions
ScriptType: v4.00+
WrapStyle: 0
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font_name},{font_size},{primary},&H000000FF,{outline},&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for caption in captions:
        text = caption.text.replace("\n", "\\N")
        events.append(
            f"Dialogue: 0,{format_ass_time(caption.start)},{format_ass_time(caption.end)},Default,,0,0,0,,{text}"
        )
    return header + "\n".join(events) + "\n"
