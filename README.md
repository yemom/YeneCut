# YeneCut AI 

> **Edit Faster. Speak Amharic. Create Without Limits.**  
> Ethiopian AI-powered Adobe Premiere Pro UXP plugin and local intelligence engine.

---

## Overview

**YeneCut AI** is an Adobe Premiere Pro UXP extension and local Python AI engine purpose-built for video editors in Ethiopia. It integrates native Adobe Premiere timeline automation with Faster-Whisper ASR, intelligent silence detection, and Ethiopian Ge'ez font typography.

### Core Capabilities

1. **Intelligent Silence Removal**
   - Energy-based and Silero VAD detection (Silero is used when installed and fails over to Energy).
   - **Target-aware editing:** the rebuild pipeline removes silence **only from the selected clip** (verified by `ProjectItem` identity); music, B-roll, and other tracks are untouched.
   - **Works on unsplit clips:** detected silences are collapsed out — speech segments are reinserted contiguously at shifted sequence positions. No manual razor-cutting needed.
   - Non-destructive marker preview; edits are grouped in one `executeTransaction` so a single Ctrl+Z undoes them (live-host undo verification: LIV-06, NOT TESTED).

2. **Amharic Auto Captions & Speech Recognition**
   - Faster-Whisper ASR (`small` by default) supporting Amharic (`am-ET`), English, and auto-detection.
   - Real word-level timestamps preserved (never replaced by estimates).
   - Ethiopian Unicode NFC handling preserving all Ge'ez punctuation (`፡`, `፥`, `፤`, `።`, `፦`).
   - Interactive transcript editor; export to UTF-8 `.srt` / `.vtt` / `.ass`; direct native Premiere transcript insertion.

3. **Ethiopian Font Studio**
   - Curated registry of Open Font License (OFL) Ethiopian fonts: Noto Sans Ethiopic, Noto Serif Ethiopic, Abyssinica SIL, Ethiopic Bold Display. Font files are not bundled; install them on your system for previews and Premiere rendering.
   - Live Ge'ez typography preview with mixed Amharic/English support.
   - Subtitle presets (YouTube, TikTok/Reels, Ethiopian News, Documentary).

### Security & Privacy

- **Loopback-only local processing** — audio, transcripts, and cuts stay on your machine (`127.0.0.1:8765`) with default-deny path authorization.
- **Pairing tokens:** the engine generates a cryptographically-secure token (persisted in `%LOCALAPPDATA%\YeneCut\engine-credentials.json`); it never logs it and never uses development credentials as defaults.

---

## Architecture

```
Adobe Premiere Pro (Host)
  └── UXP Panel (React 18 + TypeScript + Vite → apps/premiere-plugin/dist/)
        ├── premiere/timeline.service.ts  — Timeline rebuild pipeline (silence removal)
        ├── premiere/premiere.client.ts   — premierepro API adapter
        ├── premiere/compatibility.service.ts — Host version + capability detection
        ├── services/local-engine.client.ts   — HTTP client to the AI engine
        │
        │  HTTP 127.0.0.1:8765 (X-YeneCut-Token)
        ▼
Local Python AI Engine (FastAPI → apps/ai-engine/)
  ├── Silence (energy VAD + Silero, cut recommendation)
  ├── Speech (Faster-Whisper + Amharic normalization, chunked)
  ├── Subtitles (segmenter, canonical pipeline, SRT/VTT/ASS)
  ├── Fonts (system validation + Ethiopian library)
  └── Security (token auth, path sandboxing)
```

---

## Quick Start (Windows 11)

### 1. Prerequisites

```powershell
.\scripts\windows\check-prerequisites.ps1
```

Node.js (v20.19+ or v22.12+, v22 LTS recommended for Vite 8), Python (3.10+), FFmpeg (on PATH), and Adobe Premiere Pro (25.6+) recommended.

### 2. One-command setup

```powershell
.\setup-yenecut.ps1
```

Creates the Python venv, installs Python + Node.js dependencies, validates configuration, generates the pairing token when required, builds the plugin, and reports results. Idempotent — safe to run twice.

### 3. Start the AI engine

```powershell
.\start-yenecut.ps1
```

Starts the local FastAPI engine on `http://127.0.0.1:8765`, waits for the health endpoint, and prints the plugin build location.

### 4. Open in Premiere Pro

1. Open Adobe Premiere Pro (25.6+).
2. In Adobe UXP Developer Tool (UDT), click **Add Plugin...**, choose `apps\premiere-plugin\dist\manifest.json`, and click **Load**.
3. In Premiere Pro, go to **Window → UXP Plugins → YeneCut AI** (or **Window → UXP Plugins (Beta) → YeneCut AI**).
4. The panel shows your Adobe version, plugin version, and AI engine status.

### 5. Daily usage

```powershell
.\start-yenecut.ps1   # start the engine (idempotent)
.\stop-yenecut.ps1    # stop only the engine started by YeneCut
```

---

## User Guide (Workflow)

See **[USER_GUIDE.md](USER_GUIDE.md)** for the full workflow: silence removal on unsplit clips, caption generation, subtitle styles, troubleshooting, and the Help & About tabs.

Key steps for silence removal:

1. Select the clip in the timeline.
2. **Silence** tab → **Analyze Audio**.
3. Review **Edit Plan** (the exact speech segments that will remain).
4. **Preview as Markers** (non-destructive) or **Confirm Apply Cuts**.
5. Verify: every rebuilt segment is checked on the timeline and mutations are grouped in a single `executeTransaction` for one-step `Ctrl+Z` undo (live-host undo pending LIV-06 verification).

---

## Compatibility

YeneCut AI requires **Adobe Premiere Pro 25.6+** (the manifest `minVersion`). The full version matrix is in **[PREMIERE_COMPATIBILITY.md](docs/compatibility/PREMIERE_COMPATIBILITY.md)** — evidence-based statuses: PASS / PARTIAL / UNSUPPORTED / NOT TESTED.

---

## Tests

```powershell
.\scripts\windows\run-tests.ps1   # Python (pytest) + Plugin (vitest)
```

Test strategy (3 distinct levels):
1. **Automated unit tests** (`vitest` + `pytest`): timebase math, short-silence accounting, multi-segment verification, canonical caption pipelines, and Windows filesystem security.
2. **Mocked host integration tests** (`vitest` with `PremiereTimelineHostAdapter`): exercises `applySilenceCuts()` transaction orchestration and `project.lockedAccess()` action creation against a simulated Premiere host.
3. **Live-host tests (NOT TESTED on real Premiere Pro):** manual matrix **`docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`** (`LIV-01`…`LIV-19`). See **`docs/testing/TESTING.md`** for the latest observed test counts.

---

## Installation & Development Testing

See **[INSTALLATION.md](INSTALLATION.md)**.
- **Recommended testing method:** Use **Adobe UXP Developer Tool (UDT)** first (pointing to `apps\premiere-plugin\dist\manifest.json`). UDT is the reliable environment for development, live inspection, and completing the manual Level-3 host validation tests (`docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`).
- **Production packaging:** Once live-host validation passes, the `.ccx` installer package can be validated separately via Creative Cloud Desktop or UPIA.

---

## Documentation

| Doc | Purpose |
| :--- | :--- |
| [INSTALLATION.md](INSTALLATION.md) | Windows installation, setup, daily start/stop, developer loading (UDT) |
| [USER_GUIDE.md](USER_GUIDE.md) | Full user workflow: silence, captions, fonts, troubleshooting |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Architecture, workflows, 3-level testing, release process |
| [PREMIERE_COMPATIBILITY.md](docs/compatibility/PREMIERE_COMPATIBILITY.md) | Version support matrix + API evidence |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Common errors and solutions |
| [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) | Pre-release verification checklist |
| [PREMIERE_PRO_VALIDATION_PLAN.md](docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md) | Manual Level-3 real-host test matrix (LIV-01…LIV-19) |

---

## License

YeneCut AI is licensed under the MIT License. The Ethiopian fonts referenced by the font registry (Noto Sans Ethiopic, Noto Serif Ethiopic, Abyssinica SIL) are licensed under the SIL Open Font License (OFL 1.1); font files are not bundled with this repository.
