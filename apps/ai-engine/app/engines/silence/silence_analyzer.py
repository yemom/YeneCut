from __future__ import annotations

from dataclasses import dataclass

from app.schemas.models import SilenceRegion, SilenceSettings


@dataclass
class SpeechSegment:
    start: float
    end: float


def merge_intervals(intervals: list[tuple[float, float]], gap: float) -> list[tuple[float, float]]:
    if not intervals:
        return []
    ordered = sorted(intervals)
    merged = [ordered[0]]
    for start, end in ordered[1:]:
        last_start, last_end = merged[-1]
        if start <= last_end + gap:
            merged[-1] = (last_start, max(last_end, end))
        else:
            merged.append((start, end))
    return merged


def filter_intervals(intervals: list[tuple[float, float]], min_duration: float) -> list[tuple[float, float]]:
    return [(s, e) for s, e in intervals if e - s >= min_duration]


def speech_to_silence(speech: list[tuple[float, float]], duration: float) -> list[tuple[float, float]]:
    if not speech:
        return [(0.0, duration)] if duration > 0 else []
    intervals: list[tuple[float, float]] = []
    if speech[0][0] > 0:
        intervals.append((0.0, speech[0][0]))
    for (_prev_start, prev_end), (next_start, _next_end) in zip(speech, speech[1:], strict=False):
        if next_start > prev_end:
            intervals.append((prev_end, next_start))
    if speech[-1][1] < duration:
        intervals.append((speech[-1][1], duration))
    return intervals


def recommended_cuts(
    silence_intervals: list[tuple[float, float]],
    settings: SilenceSettings,
    total_duration: float,
) -> list[SilenceRegion]:
    cuts: list[SilenceRegion] = []
    for start, end in silence_intervals:
        # "Preserve short pauses" means the pause is kept in the edit, not
        # merely down-scored: a pause shorter than twice the minimum silence
        # duration is not recommended for cutting at all.
        if settings.preserve_short_pauses and (end - start) < settings.min_silence_duration * 2:
            continue

        # Preserve padding around speech safely
        if start == 0.0:
            cut_start = 0.0
            cut_end = max(0.0, end - settings.pre_speech_padding)
        elif end >= total_duration:
            cut_start = min(total_duration, start + settings.post_speech_padding)
            cut_end = total_duration
        else:
            cut_start = start + settings.post_speech_padding
            cut_end = end - settings.pre_speech_padding

        if cut_end <= cut_start or (cut_end - cut_start) < settings.min_silence_duration:
            continue

        # Recommendation heuristic score bounded between 0.50 and 0.98
        score = min(0.98, max(0.5, 0.6 + (end - start) * 0.05 + settings.sensitivity * 0.2))

        cuts.append(
            SilenceRegion(
                start=round(cut_start, 4),
                end=round(cut_end, 4),
                duration=round(cut_end - cut_start, 4),
                confidence=round(score, 4),
            )
        )
    return cuts


def filter_background_music_intervals(
    samples,
    sample_rate: int,
    silence_intervals: list[tuple[float, float]],
    music_floor_db: float = -55.0,
) -> list[tuple[float, float]]:
    """Filter out candidate silence intervals that contain a steady background music bed.

    True dead air has RMS energy well below ``music_floor_db`` (e.g., < -55 dBFS).
    A sustained music bed below the speech threshold (e.g., -45 dBFS to -52 dBFS)
    has measurable, relatively steady energy across 50 ms frames.
    """
    import numpy as np

    if sample_rate <= 0 or not silence_intervals:
        return silence_intervals

    frame_size = max(1, int(sample_rate * 0.05))
    filtered: list[tuple[float, float]] = []
    for start, end in silence_intervals:
        start_idx = max(0, int(start * sample_rate))
        end_idx = min(len(samples), int(end * sample_rate))
        segment = samples[start_idx:end_idx]
        if len(segment) < frame_size:
            filtered.append((start, end))
            continue

        frame_dbs: list[float] = []
        for i in range(0, len(segment) - frame_size + 1, frame_size):
            frame = segment[i : i + frame_size]
            rms = float(np.sqrt(np.mean(frame * frame) + 1e-12))
            frame_dbs.append(20.0 * np.log10(rms + 1e-12))

        if not frame_dbs:
            filtered.append((start, end))
            continue

        median_db = float(np.median(frame_dbs))
        std_db = float(np.std(frame_dbs))
        # Sustained energy above music_floor_db with steady envelope -> protect as music bed
        if median_db >= music_floor_db and std_db <= 8.0:
            continue
        filtered.append((start, end))
    return filtered
