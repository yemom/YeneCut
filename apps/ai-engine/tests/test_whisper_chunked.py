from __future__ import annotations

import threading
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from scipy.io import wavfile

from app.core.exceptions import JobCancelledError, ProcessingError
from app.engines.speech.whisper_engine import FasterWhisperEngine
from app.utils import ffmpeg as ffmpeg_utils


def test_transcribe_chunked_six_hour_recording_streams_without_full_load(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Simulate a 6-hour recording (21600s) and verify chunks are extracted
    individually without loading the full file into memory, and temp chunks
    are cleaned up after each iteration.
    """
    dummy_source = tmp_path / "six_hours.mp4"
    dummy_source.write_bytes(b"fake-video-header")

    extracted_windows: list[tuple[float, float]] = []

    def fake_extract_chunk(
        source_path: Path,
        output_path: Path,
        start_seconds: float,
        duration_seconds: float,
        sample_rate: int = 16000,
        cancel_event=None,
    ) -> Path:
        extracted_windows.append((start_seconds, duration_seconds))
        wavfile.write(output_path, sample_rate, np.zeros(160, dtype=np.int16))
        return output_path

    monkeypatch.setattr("app.engines.speech.whisper_engine.extract_audio_chunk_to_wav", fake_extract_chunk)

    class FakeModel:
        def transcribe(self, path: str, language=None, word_timestamps=True, vad_filter=True):
            assert Path(path).exists()
            seg = SimpleNamespace(
                start=1.0,
                end=2.0,
                text="ሰላም",
                words=[SimpleNamespace(start=1.0, end=2.0, word="ሰላም", probability=0.95)],
            )
            return [seg], SimpleNamespace(language="am")

    engine = FasterWhisperEngine(model_size="small")
    engine._model = FakeModel()

    progress_updates: list[float] = []
    language, segments = engine.transcribe_chunked(
        dummy_source,
        language="am",
        chunk_length_seconds=3600.0,
        overlap_seconds=10.0,
        total_duration=21600.0,
        progress_callback=progress_updates.append,
    )

    assert language == "am"
    assert len(extracted_windows) == 7
    assert extracted_windows[0] == (0.0, 3600.0)
    assert len(segments) == 7
    assert progress_updates[-1] == pytest.approx(1.0)
    # Every temporary chunk file must have been cleaned up
    assert not list(ffmpeg_utils.settings.temp_dir.glob("chunk_*.wav"))


def test_transcribe_chunked_boundary_speech_dedupes_text_and_words(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    sr = 16000
    wav_path = tmp_path / "boundary.wav"
    wavfile.write(wav_path, sr, np.zeros(sr * 15, dtype=np.int16))

    call_index = {"n": 0}

    class BoundaryModel:
        def transcribe(self, path: str, language=None, word_timestamps=True, vad_filter=True):
            idx = call_index["n"]
            call_index["n"] += 1
            if idx == 0:
                # Chunk 0 covers [0, 10]
                seg = SimpleNamespace(
                    start=7.5,
                    end=9.5,
                    text="እንደምን አለህ",
                    words=[
                        SimpleNamespace(start=7.5, end=8.3, word="እንደምን", probability=0.9),
                        SimpleNamespace(start=8.4, end=9.4, word="አለህ", probability=0.92),
                    ],
                )
            else:
                # Chunk 1 covers [8, 15], so local t=0.4..1.4 == global 8.4..9.4
                seg = SimpleNamespace(
                    start=0.4,
                    end=3.0,
                    text="አለህ ዛሬ",
                    words=[
                        SimpleNamespace(start=0.4, end=1.4, word="አለህ", probability=0.91),
                        SimpleNamespace(start=1.5, end=2.8, word="ዛሬ", probability=0.94),
                    ],
                )
            return [seg], SimpleNamespace(language="am")

    engine = FasterWhisperEngine()
    engine._model = BoundaryModel()

    language, segments = engine.transcribe_chunked(
        wav_path,
        language="am",
        chunk_length_seconds=10.0,
        overlap_seconds=2.0,
    )

    assert language == "am"
    assert len(segments) == 1
    assert segments[0].text == "እንደምን አለህ ዛሬ"
    assert [w.text for w in segments[0].words] == ["እንደምን", "አለህ", "ዛሬ"]


def test_transcribe_chunked_extraction_failure_reports_chunk_context_and_cleans_up(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    dummy_source = tmp_path / "broken.mp4"
    dummy_source.write_bytes(b"fake")

    def failing_extract(*_args, **_kwargs):
        raise RuntimeError("decoder exploded")

    monkeypatch.setattr(
        "app.engines.speech.whisper_engine.extract_audio_chunk_to_wav", failing_extract
    )

    engine = FasterWhisperEngine()
    engine._model = object()

    with pytest.raises(ProcessingError, match=r"chunk 1/4 at 0\.00s"):
        engine.transcribe_chunked(
            dummy_source,
            chunk_length_seconds=10.0,
            overlap_seconds=2.0,
            total_duration=30.0,
        )

    # The temporary chunk file created for the failed attempt must be removed.
    assert not list(ffmpeg_utils.settings.temp_dir.glob("chunk_*.wav"))


def test_transcribe_chunked_cancellation_stops_and_cleans_up(tmp_path: Path):
    sr = 16000
    wav_path = tmp_path / "cancel.wav"
    wavfile.write(wav_path, sr, np.zeros(sr * 25, dtype=np.int16))

    cancel_event = threading.Event()
    cancel_event.set()

    engine = FasterWhisperEngine()
    engine._model = object()

    with pytest.raises(JobCancelledError):
        engine.transcribe_chunked(
            wav_path,
            chunk_length_seconds=10.0,
            overlap_seconds=2.0,
            cancel_event=cancel_event,
        )
