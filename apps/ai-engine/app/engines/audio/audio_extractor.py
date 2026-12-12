from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

from app.core.exceptions import JobCancelledError, ProcessingError, SecurityError
from app.core.security import validate_source_path
from app.engines.audio.audio_loader import load_wav
from app.utils.ffmpeg import extract_audio_to_wav, temp_wav_path


def _wav_to_16k_mono(source: Path, output: Path) -> Path:
    audio = load_wav(source)
    samples = audio.samples
    sample_rate = audio.sample_rate
    if sample_rate != 16000:
        gcd = np.gcd(sample_rate, 16000)
        samples = resample_poly(samples, 16000 // gcd, sample_rate // gcd)
        sample_rate = 16000
    pcm = np.clip(samples, -1.0, 1.0)
    wavfile.write(output, sample_rate, (pcm * 32767).astype(np.int16))
    return output


def _identity(stat_result: os.stat_result) -> tuple[int, int, int, int]:
    return (stat_result.st_dev, stat_result.st_ino, stat_result.st_size, stat_result.st_mtime_ns)


def _remove_quietly(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def extract_audio(source_path: Path | str, max_bytes: int, cancel_event: Any = None) -> Path:
    validated = validate_source_path(str(source_path), max_bytes)
    output = temp_wav_path("audio")

    # TOCTOU mitigation: hold an open descriptor on the validated file and
    # compare identity before/after processing. The platform cannot make the
    # path-based FFmpeg interface race-free, but a swapped/replaced source is
    # detected and its output discarded instead of being processed silently.
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    source_fd = os.open(str(validated), flags)
    try:
        expected = _identity(os.fstat(source_fd))
        if _identity(os.stat(validated)) != expected:
            raise SecurityError("source file changed between validation and processing")

        if validated.suffix.lower() == ".wav":
            if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
                raise JobCancelledError("Audio extraction cancelled")
            result = _wav_to_16k_mono(validated, output)
            if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
                raise JobCancelledError("Audio extraction cancelled")
        else:
            result = extract_audio_to_wav(validated, output, cancel_event=cancel_event)

        try:
            current = _identity(os.stat(validated))
        except OSError as exc:
            raise SecurityError(f"source file disappeared during processing: {exc}") from exc
        if current != expected:
            raise SecurityError("source file was replaced or modified during processing")
        return result
    except (JobCancelledError, ProcessingError, SecurityError):
        _remove_quietly(output)
        raise
    except Exception as exc:
        _remove_quietly(output)
        raise ProcessingError(f"Could not extract audio: {exc}") from exc
    finally:
        os.close(source_fd)
