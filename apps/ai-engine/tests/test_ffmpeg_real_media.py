"""Real-FFmpeg media extraction tests.

These tests execute the actual FFmpeg executable (no fake scripts) and are
skipped with a clear reason when FFmpeg is not installed. Media fixtures are
generated at test time into pytest temporary directories; no binaries are
committed.

Run with FFmpeg available:
    $env:YENECUT_FFMPEG_PATH = "C:\\path\\to\\ffmpeg.exe"
    python -m pytest apps/ai-engine/tests/test_ffmpeg_real_media.py -q
"""

from __future__ import annotations

import shutil
import subprocess
import threading
import wave
from pathlib import Path

import numpy as np
import pytest
from scipy.io import wavfile

from app.config import settings
from app.core.exceptions import JobCancelledError, ProcessingError
from app.utils.ffmpeg import extract_audio_to_wav, probe_audio_duration, run_ffmpeg


def _resolve_ffmpeg() -> str | None:
    configured = str(settings.ffmpeg_path or "")
    if configured and Path(configured).is_file():
        return configured
    return shutil.which(configured or "ffmpeg")


FFMPEG = _resolve_ffmpeg()
pytestmark = pytest.mark.skipif(
    FFMPEG is None,
    reason="Real FFmpeg is not available; set YENECUT_FFMPEG_PATH or add ffmpeg to PATH",
)


def _encode(source: Path, output: Path, *args: str) -> Path:
    subprocess.run(
        [str(FFMPEG), "-y", "-i", str(source), *args, str(output)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        timeout=120,
    )
    assert output.exists() and output.stat().st_size > 0
    return output


def _wav_duration(path: Path) -> tuple[int, int, float]:
    with wave.open(str(path), "rb") as handle:
        rate = handle.getframerate()
        channels = handle.getnchannels()
        frames = handle.getnframes()
    return rate, channels, frames / float(rate)


@pytest.fixture(scope="module")
def source_wav(tmp_path_factory: pytest.TempPathFactory) -> Path:
    sample_rate = 44100
    duration = 6.0
    t = np.linspace(0, duration, int(sample_rate * duration), endpoint=False)
    samples = (0.4 * np.sin(2 * np.pi * 440 * t) * 32767).astype(np.int16)
    path = tmp_path_factory.mktemp("real-media") / "source.wav"
    wavfile.write(path, sample_rate, samples)
    return path


@pytest.fixture(scope="module")
def mp3_file(source_wav: Path, tmp_path_factory: pytest.TempPathFactory) -> Path:
    return _encode(source_wav, tmp_path_factory.mktemp("mp3") / "source.mp3", "-codec:a", "libmp3lame", "-b:a", "128k")


@pytest.fixture(scope="module")
def m4a_file(source_wav: Path, tmp_path_factory: pytest.TempPathFactory) -> Path:
    return _encode(source_wav, tmp_path_factory.mktemp("m4a") / "source.m4a", "-c:a", "aac", "-b:a", "128k")


@pytest.fixture(scope="module")
def mp4_with_audio(source_wav: Path, tmp_path_factory: pytest.TempPathFactory) -> Path:
    return _encode(source_wav, tmp_path_factory.mktemp("mp4") / "source.mp4", "-c:a", "aac", "-b:a", "128k")


@pytest.mark.parametrize("fixture_name,extension", [("mp3_file", ".mp3"), ("m4a_file", ".m4a"), ("mp4_with_audio", ".mp4")])
def test_extracts_real_media_to_16k_mono_wav(fixture_name: str, extension: str, request: pytest.FixtureRequest, tmp_path: Path):
    source: Path = request.getfixturevalue(fixture_name)
    output = tmp_path / f"extracted{extension}.wav"

    extract_audio_to_wav(source, output)

    assert output.exists() and output.stat().st_size > 0
    rate, channels, duration = _wav_duration(output)
    assert rate == 16000
    assert channels == 1
    assert duration == pytest.approx(6.0, abs=0.35)


def test_probes_real_mp3_duration(mp3_file: Path):
    assert probe_audio_duration(mp3_file) == pytest.approx(6.0, abs=0.25)


def test_wav_regression_still_works(source_wav: Path, tmp_path: Path):
    output = tmp_path / "from-wav.wav"
    extract_audio_to_wav(source_wav, output)
    rate, channels, duration = _wav_duration(output)
    assert (rate, channels) == (16000, 1)
    assert duration == pytest.approx(6.0, abs=0.05)


def test_video_without_audio_stream_fails_and_cleans_up(tmp_path: Path):
    video_only = tmp_path / "video-only.mp4"
    subprocess.run(
        [
            str(FFMPEG), "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:d=2",
            "-c:v", "libx264", "-an", str(video_only),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        timeout=120,
    )
    output = tmp_path / "no-audio.wav"
    with pytest.raises(ProcessingError):
        extract_audio_to_wav(video_only, output)
    assert not output.exists()


def test_corrupt_media_fails_and_cleans_up(tmp_path: Path):
    corrupt = tmp_path / "corrupt.mp4"
    corrupt.write_bytes(b"this is definitely not media")
    output = tmp_path / "corrupt.wav"
    with pytest.raises(ProcessingError):
        extract_audio_to_wav(corrupt, output)
    assert not output.exists()


def test_cancellation_terminates_real_ffmpeg(mp3_file: Path, tmp_path: Path):
    cancel_event = threading.Event()
    cancel_event.set()
    output = tmp_path / "cancelled.wav"
    with pytest.raises(JobCancelledError):
        extract_audio_to_wav(mp3_file, output, cancel_event=cancel_event)
    assert not output.exists()


def test_real_ffmpeg_timeout_kills_process(tmp_path: Path):
    output = tmp_path / "timeout.wav"
    # -re reads at native frame rate, guaranteeing the process outlives 1s.
    with pytest.raises(ProcessingError, match="timed out"):
        run_ffmpeg(
            ["-re", "-f", "lavfi", "-i", "sine=frequency=440:duration=60", str(output)],
            timeout=1,
        )
    assert not output.exists() or output.stat().st_size < 10_000_000


def test_long_media_extraction(source_wav: Path, tmp_path: Path):
    long_wav = tmp_path / "long.wav"
    with wave.open(str(source_wav), "rb") as handle:
        params = handle.getparams()
    # Repeat the source WAV five times (~30s) without loading it all via scipy.
    with wave.open(str(long_wav), "wb") as out, wave.open(str(source_wav), "rb") as handle:
        out.setparams(params)
        for _ in range(5):
            handle.setpos(0)
            out.writeframes(handle.readframes(handle.getnframes()))

    output = tmp_path / "long-extracted.wav"
    extract_audio_to_wav(long_wav, output)
    _, _, duration = _wav_duration(output)
    assert duration == pytest.approx(30.0, abs=0.1)
