from __future__ import annotations

import wave
from pathlib import Path

import numpy as np
import pytest
from scipy.io import wavfile

from app.core.exceptions import ProcessingError
from app.engines.audio.audio_loader import load_wav


def test_stereo_int16_downmix_keeps_integer_scale(tmp_path: Path):
    left = np.array([1000, -2000, 4000], dtype=np.int16)
    right = np.array([3000, -4000, 8000], dtype=np.int16)
    stereo = np.stack([left, right], axis=1)
    path = tmp_path / "stereo.wav"
    wavfile.write(path, 16000, stereo)

    audio = load_wav(path)

    expected = stereo.mean(axis=1).astype(np.float32) / 32768.0
    np.testing.assert_allclose(audio.samples, expected, rtol=0, atol=1e-7)
    assert audio.sample_rate == 16000
    assert audio.duration == pytest.approx(3 / 16000)


def test_24bit_pcm_is_scaled_by_2_pow_23_not_2_pow_31(tmp_path: Path):
    source = np.array([0, 8192, -8192, 16384, -16384], dtype=np.int16)
    path = tmp_path / "pcm24.wav"
    frames = bytearray()
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(3)
        handle.setframerate(16000)
        for value in source:
            pcm24 = int(value) << 8
            frames += (pcm24 & 0xFFFFFF).to_bytes(3, "little", signed=False)
        handle.writeframes(bytes(frames))

    audio = load_wav(path)

    expected = source.astype(np.float32) / 32768.0
    np.testing.assert_allclose(audio.samples, expected, rtol=0, atol=1e-6)


def test_float32_wav_is_not_rescaled(tmp_path: Path):
    data = np.array([0.5, -0.25, 0.0], dtype=np.float32)
    path = tmp_path / "float.wav"
    wavfile.write(path, 16000, data)

    audio = load_wav(path)

    np.testing.assert_allclose(audio.samples, data, rtol=0, atol=0)
    assert audio.sample_rate == 16000


def test_invalid_wav_raises_processing_error(tmp_path: Path):
    path = tmp_path / "broken.wav"
    path.write_bytes(b"not a wav at all")
    with pytest.raises(ProcessingError):
        load_wav(path)
