"""Run Faster-Whisper over a manifest and emit a reproducible ASR report.

Accuracy metrics require a human-reviewed ``reference_transcript`` per sample;
samples without one are still measured for timestamps/RTF but are not scored.

Manifest format (JSON):
{
  "dataset": {"name": "...", "description": "...", "license": "..."},
  "samples": [
    {"id": "AUD-01", "audio_path": "D:\\\\Eval\\\\clean.wav", "language": "am",
     "reference_transcript": "...", "duration_seconds": 42.0}
  ]
}

Usage (from the repository root):
    python apps/ai-engine/scripts/evaluate_asr.py --manifest eval.json --out report.json
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
from pathlib import Path

_ENGINE_ROOT = Path(__file__).resolve().parents[1]
if str(_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(_ENGINE_ROOT))

from app.config import settings  # noqa: E402
from app.engines.speech.asr_evaluation import evaluate_manifest  # noqa: E402
from app.engines.speech.whisper_engine import create_recognizer  # noqa: E402
from app.utils.ffmpeg import probe_audio_duration  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate Amharic/mixed ASR accuracy reproducibly.")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out")
    parser.add_argument("--model", default=settings.default_whisper_model)
    parser.add_argument("--device", default=settings.device)
    parser.add_argument("--compute-type", default=settings.compute_type)
    parser.add_argument("--language", default="am")
    parser.add_argument("--chunk-length", type=int, default=300)
    parser.add_argument("--no-word-timestamps", action="store_true")
    args = parser.parse_args()

    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8-sig"))
    recognizer = create_recognizer(args.model, args.device, args.compute_type, str(settings.model_dir))
    word_timestamps = not args.no_word_timestamps

    def transcribe(path: Path, language: str | None, with_words: bool):
        return recognizer.transcribe_chunked(
            path,
            language=language or args.language,
            word_timestamps=with_words,
            chunk_length_seconds=args.chunk_length,
            total_duration=probe_audio_duration(path),
        )

    report = evaluate_manifest(
        manifest,
        transcribe,
        model={
            "name": args.model,
            "engine": "faster-whisper",
            "configuration": {
                "device": args.device,
                "compute_type": args.compute_type,
                "language": args.language,
                "word_timestamps": word_timestamps,
                "chunk_length_seconds": args.chunk_length,
            },
        },
        hardware=platform.platform(),
        duration_fn=probe_audio_duration,
        word_timestamps=word_timestamps,
    )

    payload = json.dumps(report, indent=2, ensure_ascii=False)
    if args.out:
        Path(args.out).write_text(payload + "\n", encoding="utf-8")
    print(payload)


if __name__ == "__main__":
    main()
