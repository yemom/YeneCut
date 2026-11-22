"""Tests for the silence analysis engine (silence_analyzer + vad_detector)."""

from __future__ import annotations

import numpy as np
import pytest

from app.engines.silence.silence_analyzer import (
    filter_intervals,
    merge_intervals,
    recommended_cuts,
    speech_to_silence,
)
from app.engines.silence.vad_detector import EnergyVADDetector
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
