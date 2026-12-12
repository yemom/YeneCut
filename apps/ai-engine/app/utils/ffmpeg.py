from __future__ import annotations

import os
import subprocess
import tempfile
import threading
import time
import wave
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

from app.config import settings
from app.core.exceptions import JobCancelledError, ProcessingError


def ffmpeg_available() -> bool:
    try:
        subprocess.run(
            [settings.ffmpeg_path, "-version"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=10,
        )
        return True
    except Exception:
        return False


def _terminate_process(process: subprocess.Popen[bytes]) -> None:
    """Kill and reap a child process, tolerating races and slow teardown."""
    if process.poll() is not None:
        return
    try:
        process.kill()
    except OSError:
        pass
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass


def run_ffmpeg(args: list[str], timeout: int | None = None, cancel_event: Any = None) -> None:
    """Run FFmpeg without risking stdout/stderr pipe deadlocks.

    - ``stdin`` is ``DEVNULL`` so FFmpeg can never wait for interactive input.
    - ``stdout`` is redirected to ``DEVNULL`` (outputs are written to disk).
    - ``stderr`` is drained continuously by a daemon thread into a bounded
      ring buffer (max 64 KiB) so large FFmpeg logs can never block the child.
    - Cancellation and timeout kill and reap the process, then join the reader.
    """
    command = [settings.ffmpeg_path, "-y", *args]
    try:
        process = subprocess.Popen(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
    except FileNotFoundError as exc:
        raise ProcessingError(
            f"FFmpeg executable not found: {settings.ffmpeg_path}. "
            "Install FFmpeg and set YENECUT_FFMPEG_PATH (or FFMPEG_PATH) to ffmpeg.exe, "
            "or add it to PATH."
        ) from exc
    except OSError as exc:
        raise ProcessingError(f"Failed to start FFmpeg: {exc}") from exc

    stderr_chunks: deque[bytes] = deque()
    stderr_bytes = 0
    max_stderr_bytes = 65536

    def _drain_stderr() -> None:
        nonlocal stderr_bytes
        pipe = process.stderr
        if pipe is None:
            return
        try:
            while True:
                chunk = pipe.read(8192)
                if not chunk:
                    break
                stderr_chunks.append(chunk)
                stderr_bytes += len(chunk)
                while stderr_bytes > max_stderr_bytes and stderr_chunks:
                    dropped = stderr_chunks.popleft()
                    stderr_bytes -= len(dropped)
        except Exception:
            pass
        finally:
            try:
                pipe.close()
            except Exception:
                pass

    reader = threading.Thread(target=_drain_stderr, name="ffmpeg-stderr-drain", daemon=True)
    reader.start()

    deadline = time.monotonic() + (timeout or settings.request_timeout_seconds)
    try:
        while process.poll() is None:
            if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
                _terminate_process(process)
                raise JobCancelledError("FFmpeg process cancelled")
            if time.monotonic() > deadline:
                _terminate_process(process)
                reader.join(timeout=1)
                text = b"".join(stderr_chunks).decode("utf-8", errors="replace")
                raise ProcessingError(f"FFmpeg timed out; stderr: {text[-2000:]}")
            time.sleep(0.05)
    finally:
        reader.join(timeout=2)
        _terminate_process(process)

    if process.returncode != 0:
        text = b"".join(stderr_chunks).decode("utf-8", errors="replace")
        raise ProcessingError(f"FFmpeg failed: {text[-2000:]}")


def probe_audio_duration(source_path: Path) -> float:
    """Return media duration in seconds without loading audio samples into memory."""
    if not source_path.exists():
        raise ProcessingError(f"Source file not found: {source_path}")

    if source_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(source_path), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate <= 0:
                    raise ProcessingError("WAV file has invalid sample rate")
                return float(frames) / float(rate)
        except wave.Error:
            pass

    ffprobe_path = getattr(settings, "ffprobe_path", None) or None
    if not ffprobe_path:
        ffmpeg_p = str(settings.ffmpeg_path)
        if ffmpeg_p.lower().endswith("ffmpeg.exe"):
            ffprobe_path = ffmpeg_p[:-10] + "ffprobe.exe"
        elif ffmpeg_p.lower().endswith("ffmpeg"):
            ffprobe_path = ffmpeg_p[:-6] + "ffprobe"
        else:
            ffprobe_path = "ffprobe"

    try:
        proc = subprocess.run(
            [
                ffprobe_path,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(source_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=True,
        )
        duration = float(proc.stdout.strip())
        if duration <= 0 or not np.isfinite(duration):
            raise ProcessingError("Media duration must be positive")
        return duration
    except ProcessingError:
        raise
    except Exception as exc:
        raise ProcessingError(f"Could not determine audio duration for {source_path.name}: {exc}") from exc


def extract_audio_to_wav(source_path: Path, output_path: Path, sample_rate: int = 16000, cancel_event: Any = None) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        run_ffmpeg(
            [
                "-i",
                str(source_path),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                str(sample_rate),
                "-ac",
                "1",
                str(output_path),
            ],
            cancel_event=cancel_event,
        )
        if not output_path.exists() or output_path.stat().st_size == 0:
            raise ProcessingError("FFmpeg did not produce an audio file")
        return output_path
    except Exception:
        try:
            output_path.unlink(missing_ok=True)
        except Exception:
            pass
        raise


def _extract_wav_slice(
    source_path: Path,
    output_path: Path,
    start_seconds: float,
    duration_seconds: float,
    sample_rate: int = 16000,
    cancel_event: Any = None,
) -> Path:
    """Stream-read only the requested [start, start + duration] frames from a WAV file."""
    with wave.open(str(source_path), "rb") as wf:
        src_rate = wf.getframerate()
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        total_frames = wf.getnframes()

        if src_rate <= 0:
            raise ProcessingError("WAV file has invalid sample rate")
        if sampwidth not in (1, 2, 4):
            # Fall back to FFmpeg for unusual PCM/float encodings (e.g., 24-bit/IEEE float).
            raise wave.Error("Unsupported sample width for direct wave slicing")

        start_frame = max(0, int(start_seconds * src_rate))
        frame_count = max(0, int(round(duration_seconds * src_rate)))
        if start_frame >= total_frames or frame_count == 0:
            raise ProcessingError("Requested audio chunk is empty")
        frame_count = min(frame_count, total_frames - start_frame)

        wf.setpos(start_frame)
        raw = wf.readframes(frame_count)

    if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
        raise JobCancelledError("Audio chunk extraction cancelled")

    if sampwidth == 1:
        samples = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sampwidth == 2:
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    else:
        samples = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0

    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)

    if src_rate != sample_rate and len(samples) > 0:
        gcd = int(np.gcd(src_rate, sample_rate))
        samples = resample_poly(samples, sample_rate // gcd, src_rate // gcd).astype(np.float32)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype(np.int16)
    wavfile.write(output_path, sample_rate, pcm)
    return output_path


def extract_audio_chunk_to_wav(
    source_path: Path,
    output_path: Path,
    start_seconds: float,
    duration_seconds: float,
    sample_rate: int = 16000,
    cancel_event: Any = None,
) -> Path:
    """Extract only [start_seconds, start_seconds + duration_seconds] to a 16kHz mono WAV."""
    if duration_seconds <= 0:
        raise ProcessingError("Chunk duration must be positive")
    if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
        raise JobCancelledError("Audio chunk extraction cancelled")

    if source_path.suffix.lower() == ".wav":
        try:
            return _extract_wav_slice(
                source_path,
                output_path,
                start_seconds,
                duration_seconds,
                sample_rate=sample_rate,
                cancel_event=cancel_event,
            )
        except wave.Error:
            pass

    output_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        run_ffmpeg(
            [
                "-ss",
                f"{max(0.0, start_seconds):.6f}",
                "-t",
                f"{duration_seconds:.6f}",
                "-i",
                str(source_path),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                str(sample_rate),
                "-ac",
                "1",
                str(output_path),
            ],
            cancel_event=cancel_event,
        )
        if not output_path.exists() or output_path.stat().st_size == 0:
            raise ProcessingError("FFmpeg did not produce a chunk audio file")
        return output_path
    except Exception:
        try:
            output_path.unlink(missing_ok=True)
        except Exception:
            pass
        raise


def temp_wav_path(prefix: str = "yenecut") -> Path:
    fd, name = tempfile.mkstemp(prefix=f"{prefix}_", suffix=".wav", dir=settings.temp_dir)
    os.close(fd)
    return Path(name)
