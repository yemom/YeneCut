# YeneCut AI — Real-Audio & Caption Evaluation Procedure

**Status:** Evaluation procedure ready; **no real-audio benchmark results have been executed or claimed in this repository.**

Synthetic tones and generated noise in `tests/test_silence_analyzer.py` and `tests/test_captions.py` verify algorithmic invariants, but they do **not** establish real-world Amharic speech performance. Use this repeatable procedure with human-reviewed recordings before making any accuracy claims.

---

## 1. Required Evaluation Corpus (10 Categories)

Assemble a local, human-reviewed evaluation directory containing WAV/MP4/MOV samples across all 10 categories:

| ID | Category | Minimum Sample Guidance | Ground-Truth Needed |
| :--- | :--- | :--- | :--- |
| **AUD-01** | Clean Amharic speech | Studio/quiet-room monologue (30–90s) | Speech/silence intervals + human-reviewed Amharic transcript |
| **AUD-02** | Noisy Amharic speech | Street, cafe, or HVAC background noise (30–90s) | Speech/silence intervals + human-reviewed Amharic transcript |
| **AUD-03** | Low-volume speech | Quiet/distant mic speaker (-28 dBFS to -20 dBFS) | Speech/silence intervals + human-reviewed Amharic transcript |
| **AUD-04** | Background music | Speech mixed with instrumental/vocal music bed | Speech/silence intervals + human-reviewed Amharic transcript |
| **AUD-05** | Multiple speakers | Interview or overlapping dialogue | Speech/silence intervals + human-reviewed Amharic transcript |
| **AUD-06** | Natural pauses | Conversational speech with short 0.3–2.0s pauses and long >=5s pauses | Speech/silence intervals |
| **AUD-07** | Short utterances | Brief single-word or 1–2s interjections surrounded by silence | Speech/silence intervals |
| **AUD-08** | Speech at file boundaries | Speech starting at 0.0s and ending at file EOF | Speech/silence intervals |
| **AUD-09** | Long-form speech | 15–60 minute recording | Speech/silence intervals (sampled or full) + transcript |
| **AUD-10** | Music-only samples | Instrumental and vocal music with zero speech | Empty speech intervals (or music-only label) |

---

## 2. Metrics & Ground-Truth Rules

### 2.1 Voice Activity / Silence Detection Metrics
When human-annotated speech intervals `[(start, end), ...]` are available, evaluate on a 10 ms time grid:
- **Speech Preservation Rate:** fraction of ground-truth speech duration that remains un-cut (not falsely marked as cuttable silence).
- **Precision (Speech):** `TP_speech / (TP_speech + FP_speech)`.
- **Recall (Speech):** `TP_speech / (TP_speech + FN_speech)`.
- **F1 Score:** `2 * Precision * Recall / (Precision + Recall)`.

### 2.2 Transcription Metrics (WER / CER)
- Compute **WER** (Word Error Rate) and **CER** (Character Error Rate, important for Ge'ez/Amharic morphology) **only** when a human-reviewed reference transcript exists for that sample.
- Never extrapolate or fabricate WER/CER values.

### 2.3 Canonical Caption Consistency Check
For each transcribed sample, generate **SRT**, **VTT**, and **Premiere JSON** from the same canonical `CaptionSegment[]` output:
1. Verify segment count and text match across SRT, VTT, and Premiere JSON.
2. When real ASR word timings are supplied, verify Premiere JSON preserves those exact word `start`/`end` and `confidence` values.
3. When word timings are absent, verify Premiere JSON leaves `words` empty (`[]`) rather than inventing word timestamps.

---

## 3. Repeatable Execution Command

Create a local manifest JSON file (for example `eval_manifest.json`):
```json
[
  {
    "id": "AUD-01",
    "category": "clean_amharic",
    "audio_path": "D:\\EvalMedia\\clean_amharic.wav",
    "min_silence_duration": 0.5,
    "threshold_db": -35.0,
    "speech_intervals": [[0.5, 12.4], [14.0, 28.1]],
    "reference_transcript": "..."
  }
]
```

Run the evaluation harness from `apps/ai-engine`:
```powershell
$env:YENECUT_MEDIA_ROOT = "D:\EvalMedia"
python scripts/evaluate_real_audio.py --manifest D:\EvalMedia\eval_manifest.json --out D:\EvalMedia\eval_report.json
```

---

## 4. Recorded Results Template (Unexecuted)

| ID | Category | Speech Preservation | Precision | Recall | F1 | WER | CER | Canonical Export Check | Date / Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| AUD-01 | Clean Amharic speech | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-02 | Noisy Amharic speech | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-03 | Low-volume speech | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-04 | Background music | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-05 | Multiple speakers | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-06 | Natural pauses | NOT RUN | NOT RUN | NOT RUN | NOT RUN | N/A | N/A | NOT RUN | |
| AUD-07 | Short utterances | NOT RUN | NOT RUN | NOT RUN | NOT RUN | N/A | N/A | NOT RUN | |
| AUD-08 | Speech at boundaries | NOT RUN | NOT RUN | NOT RUN | NOT RUN | N/A | N/A | NOT RUN | |
| AUD-09 | Long-form speech | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | |
| AUD-10 | Music-only samples | NOT RUN | NOT RUN | NOT RUN | NOT RUN | N/A | N/A | N/A | |
