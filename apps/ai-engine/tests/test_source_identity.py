from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from scipy.io import wavfile

from app.core.exceptions import SecurityError
from app.core.security import authorize_media_path, clear_path_authorizations
from app.engines.audio.audio_extractor import extract_audio


def _write_wav(path: Path, frames: int = 1600) -> Path:
    wavfile.write(path, 16000, np.zeros(frames, dtype=np.int16))
    return path


@pytest.fixture(autouse=True)
def _clean_auth():
    clear_path_authorizations()
    yield
    clear_path_authorizations()


def test_normal_source_is_processed_and_returned(tmp_path: Path):
    source = _write_wav(tmp_path / "normal.wav")
    authorize_media_path(source)

    output = extract_audio(source, max_bytes=10_000_000)
    try:
        assert output.exists() and output.stat().st_size > 0
    finally:
        output.unlink(missing_ok=True)


def test_source_replaced_during_processing_is_rejected_and_output_removed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    source = _write_wav(tmp_path / "race.wav")
    authorize_media_path(source)

    def replacing_processor(input_path: Path, output_path: Path) -> Path:
        # Simulate an attacker swapping the validated file mid-processing.
        input_path.write_bytes(b"RIFF" + b"\x00" * 512)
        output_path.write_bytes(b"partial-output")
        return output_path

    monkeypatch.setattr(
        "app.engines.audio.audio_extractor._wav_to_16k_mono", replacing_processor
    )

    with pytest.raises(SecurityError, match="replaced or modified"):
        extract_audio(source, max_bytes=10_000_000)

    assert source.exists()  # the attacker-controlled file, not the output
    # The contaminated output must not survive in the engine temp directory.
    from app.utils.ffmpeg import settings

    temp_files = list(settings.temp_dir.glob("audio_*.wav"))
    assert all(b"partial-output" not in p.read_bytes() for p in temp_files)
