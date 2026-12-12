from __future__ import annotations

import sys
import threading
import wave
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from scipy.io import wavfile

from app.config import settings
from app.core.exceptions import JobCancelledError, ProcessingError
from app.utils import ffmpeg as ffmpeg_mod
from app.utils.ffmpeg import (
    extract_audio_chunk_to_wav,
    extract_audio_to_wav,
    probe_audio_duration,
    run_ffmpeg,
)


def _write_fake_ffmpeg_script(tmp_path: Path, body: str) -> Path:
    script = tmp_path / "fake_ffmpeg.py"
    script.write_text(body, encoding="utf-8")
    if sys.platform == "win32":
        wrapper = tmp_path / "fake_ffmpeg.cmd"
        wrapper.write_text(f'@"{sys.executable}" "{script}" %*\r\n', encoding="utf-8")
        return wrapper
    wrapper = tmp_path / "fake_ffmpeg.sh"
    wrapper.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n', encoding="utf-8")
    wrapper.chmod(0o755)
    return wrapper


def test_run_ffmpeg_drains_large_stderr_without_deadlock(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    # Emit 512 KiB to stderr (> OS pipe buffer) and exit 0; must not deadlock.
    fake = _write_fake_ffmpeg_script(
        tmp_path,
        (
            "import sys\n"
            "chunk = ('x' * 4096 + '\\n').encode()\n"
            "for _ in range(128):\n"
            "    sys.stderr.buffer.write(chunk)\n"
            "sys.stderr.buffer.flush()\n"
            "sys.exit(0)\n"
        ),
    )
    monkeypatch.setattr(ffmpeg_mod, "settings", replace(settings, ffmpeg_path=str(fake)))
    run_ffmpeg(["-version"], timeout=10)


def test_run_ffmpeg_timeout_kills_process(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    fake = _write_fake_ffmpeg_script(
        tmp_path,
        "import time\ntime.sleep(30)\n",
    )
    monkeypatch.setattr(ffmpeg_mod, "settings", replace(settings, ffmpeg_path=str(fake)))
    with pytest.raises(ProcessingError, match="timed out"):
        run_ffmpeg(["-version"], timeout=1)


def test_run_ffmpeg_cancel_kills_process(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    fake = _write_fake_ffmpeg_script(
        tmp_path,
        "import time\ntime.sleep(30)\n",
    )
    monkeypatch.setattr(ffmpeg_mod, "settings", replace(settings, ffmpeg_path=str(fake)))
    cancel_event = threading.Event()
    timer = threading.Timer(0.15, cancel_event.set)
    timer.start()
    try:
        with pytest.raises(JobCancelledError):
            run_ffmpeg(["-version"], timeout=15, cancel_event=cancel_event)
    finally:
        timer.cancel()


def test_run_ffmpeg_missing_binary_raises_processing_error(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(ffmpeg_mod, "settings", replace(settings, ffmpeg_path="definitely-nonexistent-ffmpeg-binary-xyz"))
    with pytest.raises(ProcessingError, match="not found"):
        run_ffmpeg(["-version"])


def test_extract_audio_to_wav_cleans_temp_file_on_failure(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    fake = _write_fake_ffmpeg_script(
        tmp_path,
        "import sys\nsys.stderr.write('boom')\nsys.exit(1)\n",
    )
    monkeypatch.setattr(ffmpeg_mod, "settings", replace(settings, ffmpeg_path=str(fake)))
    src = tmp_path / "input.mp4"
    src.write_bytes(b"not-a-real-mp4")
    out = tmp_path / "out.wav"
    out.write_bytes(b"stale")
    with pytest.raises(ProcessingError):
        extract_audio_to_wav(src, out)
    assert not out.exists()


def test_probe_and_extract_wav_chunk_slice(tmp_path: Path):
    sr = 16000
    duration = 10.0
    t = np.linspace(0, duration, int(sr * duration), endpoint=False)
    samples = (0.3 * np.sin(2 * np.pi * 440 * t) * 32767).astype(np.int16)
    src = tmp_path / "long.wav"
    wavfile.write(src, sr, samples)

    assert probe_audio_duration(src) == pytest.approx(10.0, abs=0.01)

    chunk_out = tmp_path / "chunk.wav"
    extract_audio_chunk_to_wav(src, chunk_out, start_seconds=3.0, duration_seconds=2.5, sample_rate=16000)
    assert chunk_out.exists()
    with wave.open(str(chunk_out), "rb") as wf:
        assert wf.getframerate() == 16000
        assert wf.getnchannels() == 1
        assert wf.getnframes() / wf.getframerate() == pytest.approx(2.5, abs=0.01)
