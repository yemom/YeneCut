# YENECUT AI — TESTING & QUALITY ASSURANCE GUIDE

## 1. Three-Level Testing Architecture

YeneCut AI separates verification into three distinct levels so automated coverage is never confused with real Adobe Premiere Pro host verification:

1. **Level 1 — Automated Unit Tests** (`vitest` & `pytest`):
   - Pure timeline math (`timebase.test.ts`, `timeline.rebuild.test.ts` short-silence accounting), canonical subtitle pipelines (`test_captions.py`), Amharic normalization (`test_regressions.py`), and Windows filesystem security (`test_security_paths.py`).
2. **Level 2 — Mocked Host Integration Tests** (`vitest` with `PremiereTimelineHostAdapter` & mock sequence/tracks):
   - `timeline.transaction.test.ts` exercises the real `applySilenceCuts()` orchestration against a simulated Premiere host (verifying `lockedAccess`, single named `executeTransaction`, action registration, and failure handling).
   - `timeline.rebuild.test.ts` exercises `verifyRebuildResult()` across multi-segment, multi-track, missing, duplicate, and full-removal cases.
   - `compatibility.service.test.ts` & `premiere.client.test.ts` verify host capability checks and clip-isolation mapping against mocked UXP objects.
3. **Level 3 — Live-Host Validation (Manual, NOT TESTED)** (`docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`):
   - `LIV-01` through `LIV-19` must be executed inside a real Adobe Premiere Pro 25.6+ session on Windows (`Window → UXP Plugins → YeneCut AI`, loaded via `apps\premiere-plugin\dist\manifest.json` in UDT).

---

## 2. Running Automated Tests

### Run All Automated Tests (Root Workspace)
```bash
npm test
```

### Run TypeScript Suite Only
```bash
npm run test:plugin
```

### Run Python Suite Only
```bash
npm run test:ai
# or from repo root:
python -m pytest apps/ai-engine/tests -q --rootdir=apps/ai-engine
```

### Run TypeScript Typecheck & Production Build
```bash
npm run typecheck:plugin
npm run build
```

---

## 3. Test Coverage Matrix

| Area | Test File | Level | Key Test Cases |
| :--- | :--- | :--- | :--- |
| **Timebase & Frame Rates** | `timebase.test.ts` | Unit | 23.976, 24, 25, 29.97, 50, 59.94 fps `254016000000` tick clock |
| **Rebuild & Short-Silence Accounting** | `timeline.rebuild.test.ts` | Unit + Mocked Host | Contiguous segment collapse, short-pause preservation (`minSilenceDuration`), multi-segment & multi-track `verifyRebuildResult()` |
| **Transaction & Lock Orchestration** | `timeline.transaction.test.ts` | Mocked Host | Real `applySilenceCuts()` via `PremiereTimelineHostAdapter`, `lockedAccess`, single named transaction, refusal/failure surfacing |
| **Clip Isolation & Mapping** | `premiere.client.test.ts`, `timeline.identity.test.ts` | Unit + Mocked Host | Unrelated track isolation, source in/out clamping, clip identity |
| **Compatibility & UI** | `compatibility.service.test.ts`, `App.test.tsx` | Unit + Mocked Host | Minimum Premiere version (25.6+) detection, UI navigation, cut confirmation |
| **Filesystem Security & Auth** | `test_security_paths.py`, `test_regressions.py` | Unit + FastAPI TestClient | Default-deny media/output roots, explicit clip authorization, UNC/device/extended/reserved/ADS/symlink/junction blocking, atomic overwrite, `401` token rejection |
| **Captions & Word Timings** | `test_captions.py` | Unit | Canonical SRT/VTT/Premiere JSON, real word-timestamp preservation without fabrication, `am-ET` / `und` language handling |
| **VAD, Audio & Fonts** | `test_silence.py`, `test_silence_analyzer.py`, `test_fonts.py`, `test_jobs.py` | Unit + API | Synchronous silence detection, provider metadata, sensitivity/short-pause behavior, font signature validation, job lifecycle, bounded inference |
| **FFmpeg Safety** | `test_ffmpeg.py` | Unit | Pipe-drain (no deadlock), timeout, cancellation, missing binary, temp cleanup, chunk slicing |
| **Chunked Whisper** | `test_whisper_chunked.py` | Unit + Mocked Model | 6-hour streaming extraction, boundary word de-duplication, extraction failure context, cancellation cleanup |
| **Selection Identity** | `context-selection.test.ts`, `premiere.client.test.ts` | Unit | Selected timeline clip used strictly; no Project Bin substitution; ambiguity rejected; explicit Project panel selection honored |
| **Workflow Target Binding** | `useSilenceWorkflow.test.ts`, `useCaptionWorkflow.test.ts` | Unit (React hooks) | Analysis/transcript results invalidated when the selected clip or media changes; stale async responses discarded |
| **Caption Export** | `file-export.test.ts` | Unit | UXP save-dialog write path, user cancellation, write-failure propagation |
| **Audio I/O** | `test_audio_loader.py` | Unit | Stereo integer downmix scaling, 24-bit normalization, float WAV pass-through, corrupt WAV rejection |

---

## 4. Latest Observed Automated Results

Run on **2026-12-12** (Windows, Node/npm workspace, Python 3.13.4). These are automated/mocked results only; they are **not** live Premiere Pro validation.

| Command | Observed result |
| :--- | :--- |
| `npm run test:plugin` | **PASS** — 169 tests in 11 files |
| `python -m pytest apps/ai-engine/tests -q --rootdir=apps/ai-engine` (FFmpeg configured) | **PASS** — 207 tests (10 real-media tests skip with a clear reason when FFmpeg is unavailable) |
| `npm run test:e2e:chrome` | **PASS** — 8 Playwright tests in headed Google Chrome against the real FastAPI engine |
| `npm test` | **PASS** — plugin suite + Python suite |
| `npm run typecheck:plugin` | **PASS** — no TypeScript errors |
| `npm run lint` | **PASS** — 0 errors, warnings only (Adobe host-boundary `any`) |
| `python -m ruff check apps/ai-engine` | **PASS** |
| `npm run build` | **PASS** — UXP build validated |

**Not executed here:** live-host Premiere Pro validation (`LIV-01`…`LIV-19`, **BLOCKED** — Premiere Pro is not installed; see `LIV_TRACEABILITY_MATRIX.md`), human-reviewed real Amharic ASR accuracy (`NOT TESTED` — the benchmark harness `scripts/evaluate_asr.py` is ready but no licensed, human-reviewed corpus was available), and Silero VAD (optional dependency not installed; Energy VAD used).

FFmpeg 9.1 was installed via winget during this verification and the real-media extraction tests (WAV/MP3/M4A/MP4, corrupt media, no-audio stream, cancellation, timeout, long media) executed against it.
