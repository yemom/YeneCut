from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

# Allow running as `python scripts/evaluate_real_audio.py` from any cwd.
_ENGINE_ROOT = Path(__file__).resolve().parents[1]
if str(_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(_ENGINE_ROOT))

from app.config import settings  # noqa: E402
from app.core.security import authorize_media_path  # noqa: E402
from app.engines.silence.silence_pipeline import analyze_silence_file  # noqa: E402
from app.schemas.models import SilenceSettings  # noqa: E402


def _levenshtein(seq_a: list[str], seq_b: list[str]) -> int:
    dp = list(range(len(seq_b) + 1))
    for i, item_a in enumerate(seq_a, start=1):
        prev = dp[0]
        dp[0] = i
        for j, item_b in enumerate(seq_b, start=1):
            cur = dp[j]
            cost = 0 if item_a == item_b else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = cur
    return dp[-1]


def compute_wer(reference: str, hypothesis: str) -> float | None:
    ref_words = reference.strip().split()
    if not ref_words:
        return None
    hyp_words = hypothesis.strip().split()
    return _levenshtein(ref_words, hyp_words) / len(ref_words)


def compute_cer(reference: str, hypothesis: str) -> float | None:
    ref_chars = list(reference.strip())
    if not ref_chars:
        return None
    hyp_chars = list(hypothesis.strip())
    return _levenshtein(ref_chars, hyp_chars) / len(ref_chars)


def compute_interval_metrics(
    duration: float,
    gt_speech: list[list[float]],
    silence_regions: list[tuple[float, float]],
    step: float = 0.01,
) -> dict[str, float]:
    n_frames = max(1, int(round(duration / step)))
    tp = fp = fn = 0
    for idx in range(n_frames):
        t = (idx + 0.5) * step
        in_gt_speech = any(s <= t <= e for s, e in gt_speech)
        in_pred_silence = any(s <= t <= e for s, e in silence_regions)
        in_pred_speech = not in_pred_silence
        if in_gt_speech and in_pred_speech:
            tp += 1
        elif not in_gt_speech and in_pred_speech:
            fp += 1
        elif in_gt_speech and not in_pred_speech:
            fn += 1

    gt_total = tp + fn
    preservation = (tp / gt_total) if gt_total > 0 else 1.0
    precision = (tp / (tp + fp)) if (tp + fp) > 0 else 0.0
    recall = (tp / (tp + fn)) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return {
        "speech_preservation": round(preservation, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
    }


def evaluate_manifest(manifest_path: Path) -> list[dict[str, Any]]:
    # utf-8-sig tolerates the BOM written by Windows PowerShell's utf8 encoder.
    entries = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    results: list[dict[str, Any]] = []
    for entry in entries:
        audio_path = authorize_media_path(entry["audio_path"])
        silence_settings = SilenceSettings(
            threshold_db=float(entry.get("threshold_db", -35.0)),
            min_silence_duration=float(entry.get("min_silence_duration", 0.5)),
        )
        analysis = analyze_silence_file(
            audio_path,
            silence_settings,
            max_bytes=settings.max_upload_bytes,
            max_duration=settings.max_audio_duration_seconds,
            vad_provider=settings.vad_provider,
        )
        duration = analysis.duration
        regions = analysis.regions
        meta = analysis.detector_metadata
        region_pairs = [(r.start, r.end) for r in regions]

        item_result: dict[str, Any] = {
            "id": entry["id"],
            "category": entry.get("category", "unknown"),
            "duration_seconds": round(duration, 3),
            "detected_silence_count": len(regions),
            "detector_provider": meta.get("provider"),
        }
        if "speech_intervals" in entry and entry["speech_intervals"] is not None:
            item_result["vad_metrics"] = compute_interval_metrics(
                duration, entry["speech_intervals"], region_pairs
            )
        if entry.get("reference_transcript") and entry.get("hypothesis_transcript"):
            item_result["wer"] = compute_wer(
                entry["reference_transcript"], entry["hypothesis_transcript"]
            )
            item_result["cer"] = compute_cer(
                entry["reference_transcript"], entry["hypothesis_transcript"]
            )
        results.append(item_result)
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate YeneCut AI on human-reviewed audio.")
    parser.add_argument("--manifest", required=True, help="Path to evaluation manifest JSON.")
    parser.add_argument("--out", help="Optional path to write JSON results.")
    args = parser.parse_args()

    results = evaluate_manifest(Path(args.manifest))
    payload = json.dumps(results, indent=2, ensure_ascii=False)
    if args.out:
        Path(args.out).write_text(payload + "\n", encoding="utf-8")
    print(payload)


if __name__ == "__main__":
    main()
