"""Tests for the silence analysis engine (silence_analyzer + vad_detector)."""

from __future__ import annotations

import numpy as np
import pytest

from app.engines.silence.silence_analyzer import (
    filter_background_music_intervals,
    filter_intervals,
    merge_intervals,
    recommended_cuts,
    speech_to_silence,
)
from app.engines.silence.vad_detector import EnergyVADDetector, create_vad_detector
from app.schemas.models import SilenceSettings


def test_merge_intervals_merges_nearby():
    assert merge_intervals([(0, 1.0), (1.05, 2.0)], gap=0.1) == [(0, 2.0)]
    assert merge_intervals([(0, 1.0), (2.5, 3.0)], gap=0.1) == [(0, 1.0), (2.5, 3.0)]


def test_merge_intervals_empty():
    assert merge_intervals([], gap=0.1) == []


def test_filter_intervals():
    assert filter_intervals([(0, 2.0), (2.5, 4.0)], min_duration=1.5) == [(0, 2.0), (2.5, 4.0)]
    assert filter_intervals([(0, 2.0), (2.5, 4.0)], min_duration=1.6) == [(0, 2.0)]
    assert filter_intervals([], min_duration=0.5) == []


def test_speech_to_silence_empty_speech():
    assert speech_to_silence([], 10.0) == [(0.0, 10.0)]
    assert speech_to_silence([], 0.0) == []


def test_speech_to_silence_gaps():
    speech = [(1.0, 2.0), (3.0, 4.0)]
    assert speech_to_silence(speech, 5.0) == [(0.0, 1.0), (2.0, 3.0), (4.0, 5.0)]


def test_speech_to_silence_no_interior_gap():
    assert speech_to_silence([(0.0, 5.0)], 5.0) == []


def test_recommended_cuts_basic():
    cuts = recommended_cuts([(2.0, 8.0)], SilenceSettings(), total_duration=10.0)
    assert len(cuts) == 1
    # post/pre padding applied
    assert cuts[0].start == pytest.approx(2.1)
    assert cuts[0].end == pytest.approx(7.9)
    assert cuts[0].duration == pytest.approx(5.8)
    assert 0.5 <= cuts[0].confidence <= 1.0


def test_recommended_cuts_skips_short_regions():
    # 0.3s region - 0.2s padding < min_silence_duration 0.5 -> skipped
    assert recommended_cuts([(0.0, 0.3)], SilenceSettings(), total_duration=10.0) == []


def test_recommended_cuts_first_region_starts_at_zero():
    cuts = recommended_cuts([(0.0, 5.0)], SilenceSettings(), total_duration=10.0)
    assert len(cuts) == 1
    assert cuts[0].start == 0.0


def test_energy_vad_detects_speech_bursts():
    sr = 16000
    t = np.linspace(0, 4.0, int(sr * 4.0), endpoint=False)
    audio = np.zeros(int(sr * 4.0), dtype=np.float32)
    burst = slice(int(sr * 0.5), int(sr * 1.5))
    audio[burst] = 0.5 * np.sin(2 * np.pi * 220 * t[burst])
    detector = EnergyVADDetector(threshold_db=-40.0, min_speech_duration=0.2)
    speech = detector.detect(audio, sr)
    assert len(speech) == 1
    start, end = speech[0]
    assert start <= 0.6
    assert end >= 1.4
    assert detector.get_metadata()["provider"] == "energy"


def test_energy_vad_detects_nothing_in_silence():
    sr = 16000
    audio = np.zeros(int(sr * 2.0), dtype=np.float32)
    detector = EnergyVADDetector(threshold_db=-40.0, min_speech_duration=0.2)
    assert detector.detect(audio, sr) == []


def test_energy_vad_noise_tolerance_raises_effective_threshold():
    detector = EnergyVADDetector(threshold_db=-40.0, noise_tolerance=0.55)
    assert detector.effective_threshold_db == pytest.approx(-35.0)
    assert detector.get_metadata()["effective_threshold_db"] == pytest.approx(-35.0)


def test_energy_vad_sensitivity_affects_detection_threshold():
    neutral = EnergyVADDetector(threshold_db=-40.0, sensitivity=0.5)
    sensitive = EnergyVADDetector(threshold_db=-40.0, sensitivity=0.9)
    conservative = EnergyVADDetector(threshold_db=-40.0, sensitivity=0.1)

    # Higher sensitivity lowers the cutoff (keeps quieter speech).
    assert sensitive.effective_threshold_db < neutral.effective_threshold_db
    assert neutral.effective_threshold_db < conservative.effective_threshold_db
    assert sensitive.get_metadata()["sensitivity"] == pytest.approx(0.9)

    detector = create_vad_detector(vad_provider="energy", sensitivity=0.9)
    assert detector.get_metadata()["sensitivity"] == pytest.approx(0.9)


def test_recommended_cuts_preserves_short_pauses_when_enabled():
    # 0.8s pause with min_silence 0.5s is shorter than 2x min -> preserved.
    enabled = SilenceSettings(min_silence_duration=0.5, preserve_short_pauses=True)
    assert recommended_cuts([(1.0, 1.8)], enabled, total_duration=10.0) == []

    disabled = SilenceSettings(min_silence_duration=0.5, preserve_short_pauses=False)
    cuts = recommended_cuts([(1.0, 1.8)], disabled, total_duration=10.0)
    assert len(cuts) == 1
    assert cuts[0].duration == pytest.approx(0.6)

    # A long pause is still cut even when short pauses are preserved.
    long_pause = recommended_cuts([(1.0, 3.0)], enabled, total_duration=10.0)
    assert len(long_pause) == 1


def test_energy_vad_preserve_breathing_keeps_adjacent_soft_breath():
    sr = 16000
    audio = np.zeros(int(sr * 3.0), dtype=np.float32)
    t = np.linspace(0, 3.0, int(sr * 3.0), endpoint=False)
    # Speech from 1.0s to 1.5s (-6 dBFS)
    s_slice = slice(int(sr * 1.0), int(sr * 1.5))
    audio[s_slice] = 0.5 * np.sin(2 * np.pi * 220 * t[s_slice])
    # Soft breath frame from 1.50s to 1.52s (~ -43 dBFS, just below -40 dB cutoff)
    b_slice = slice(int(sr * 1.5), int(sr * 1.52))
    audio[b_slice] = 0.01 * np.sin(2 * np.pi * 150 * t[b_slice])

    with_breath = EnergyVADDetector(threshold_db=-40.0, min_speech_duration=0.2, preserve_breathing=True)
    without_breath = EnergyVADDetector(threshold_db=-40.0, min_speech_duration=0.2, preserve_breathing=False)

    seg_with = with_breath.detect(audio, sr)
    seg_without = without_breath.detect(audio, sr)
    assert len(seg_with) == 1 and len(seg_without) == 1
    assert seg_with[0][1] > seg_without[0][1]


def test_filter_background_music_intervals_protects_steady_music_bed():
    sr = 16000
    t = np.linspace(0, 4.0, int(sr * 4.0), endpoint=False)
    audio = np.zeros(int(sr * 4.0), dtype=np.float32)
    # Steady -45 dBFS music bed in [0.5, 2.0]
    m_slice = slice(int(sr * 0.5), int(sr * 2.0))
    audio[m_slice] = 0.008 * np.sin(2 * np.pi * 330 * t[m_slice])
    # Pure dead air in [2.5, 3.8]
    kept = filter_background_music_intervals(audio, sr, [(0.5, 2.0), (2.5, 3.8)])
    assert kept == [(2.5, 3.8)]


def test_create_vad_detector_reports_configured_provider():
    det = create_vad_detector(vad_provider="energy")
    meta = det.get_metadata()
    assert meta["provider"] == "energy"
    assert meta["configured_provider"] == "energy"


def test_explicit_silero_request_without_dependency_fails_clearly(monkeypatch):
    from app.core.exceptions import EngineUnavailableError
    from app.engines.silence import vad_detector as vd

    monkeypatch.setattr(vd, "_silero_available", lambda: False)
    with pytest.raises(EngineUnavailableError, match="Silero VAD was requested"):
        vd.create_vad_detector(vad_provider="silero")


def test_auto_provider_falls_back_to_energy_with_truthful_metadata(monkeypatch):
    from app.engines.silence import vad_detector as vd

    monkeypatch.setattr(vd, "_silero_available", lambda: False)
    meta = vd.create_vad_detector(vad_provider="auto").get_metadata()
    assert meta["provider"] == "energy"
    assert meta["configured_provider"] == "auto"
