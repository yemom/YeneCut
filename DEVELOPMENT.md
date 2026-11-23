# YeneCut AI — Developer Documentation

Architecture, development workflow, and release process. For end-user installation, see `INSTALLATION.md`. For the version-support matrix, see `PREMIERE_COMPATIBILITY.md`. For general troubleshooting, see `TROUBLESHOOTING.md`.

---

## 1. Architecture Overview

```
Adobe Premiere Pro (host, UXP)
├── YeneCut AI Panel (React 18 + TypeScript + Vite → apps/premiere-plugin/dist/)
│   ├── Apps: Home / Silence / Captions / Fonts / Presets / Settings / Help / About
│   ├── Services: services/local-engine.client.ts — HTTP client to the AI engine
│   ├── Premiere integration: premiere/premiere.client.ts — UXP host adapter
│   ├── Timeline engine: premiere/timeline.service.ts — rebuild pipeline (silence removal)
│   └── Compatibility: premiere/compatibility.service.ts — version/feature detection
│         │
│         └── HTTP 127.0.0.1:8765 with X-YeneCut-Token
│               │
│               ▼
Local AI Engine (FastAPI → apps/ai-engine/)
├── Routes: health, audio, silence, transcription, captions, premiere_transcript, fonts, jobs
├── Engines:
│     ├── Silence: energy VAD + Silero fallback, silence analysis, cut recommendation
│     ├── Speech: Faster-Whisper ASR (Amharic + English), chunked transcription
│     ├── Subtitles: segmenter, canonical pipeline, SRT/VTT/ASS generators, timestamp aligner
│     ├── Fonts: system font validation + Curated Ethiopian font library (app/storage/fonts.json)
│     └── Utils: FFmpeg subprocess wrapper (app/utils/ffmpeg.py)
└── Security: token auth (config.py), path sandboxing (core/security.py)
```

### Workspace layout

| Path | Purpose |
| :--- | :--- |
| `apps/premiere-plugin/` | UXP plugin (React + TypeScript + Vite) |
| `apps/ai-engine/` | Local Python FastAPI engine |
| `packages/typography/` | Subtitle preset styles (`SUBTITLE_PRESETS`) |
| `packages/shared-types/` | Shared TypeScript types |
| `packages/contracts/` | Shared endpoint contracts |
| `packages/subtitle-core/` | Subtitle time-format helpers |
| `scripts/windows/` | Dev workflow scripts |
| `docs/` | Architecture, testing, security, validation, audit docs |

---

## 2. Development Workflow

### 2.1 Prerequisites

- Windows 11, Node.js 20.19+ or 22.12+ (v22 LTS recommended for Vite 8), Python 3.10+ (3.13 recommended), FFmpeg on PATH (optional for non-WAV).

### 2.2 First setup (idempotent)

```powershell
.\setup-yenecut.ps1
```

Creates the venv, installs deps, validates config, generates the pairing token when required, and builds the plugin.

### 2.3 Daily startup

```powershell
.\start-yenecut.ps1     # starts the engine, waits for /health, prints plugin path
```

### 2.4 Daily stop

```powershell
.\stop-yenecut.ps1      # stops ONLY the engine process started by start-yenecut.ps1
```

### 2.5 Full test suite

```powershell
.\scripts\windows\run-tests.ps1      # pytest (ai-engine) + vitest (premiere-plugin)
```

### 2.6 Manual plugin loading (UDT)

See `INSTALLATION.md` § 5. After `npm run build --prefix apps\premiere-plugin`, click **Reload** in the panel or in UDT after changes.

### 2.7 Other commands

```powershell
npm run build --prefix apps\premiere-plugin   # rebuild plugin dist
npm run typecheck --prefix apps\premiere-plugin
npm test --prefix apps\premiere-plugin        # vitest (107 tests across 7 files)
& 'apps\ai-engine\.venv\Scripts\python.exe' -m pytest apps\ai-engine\tests -q --rootdir=apps\ai-engine  # 95 tests across 8 files
.\scripts\windows\build-plugin.ps1            # vite build + validation
.\scripts\windows\package-distribution.ps1    # build YeneCut-AI.ccx + zip
```

### 2.8 Engine scripts

- `scripts/windows/start-ai-engine.ps1` — foreground start (Ctrl+C to stop)
- `scripts/windows/setup-python.ps1` — venv + pip install
- `scripts/windows/setup-ai-engine.ps1` — pairing token + dirs
- `scripts/windows/check-prerequisites.ps1` — full prereq health check

---

## 3. Testing Strategy (3 Levels)

### Level 1 — Automated (green)

| Suite | Location | What it covers |
| :--- | :--- | :--- |
| Plugin tests | `apps/premiere-plugin` (vitest, 107 tests) | Timebase conversion (28 tests), version parsing, compatibility service, rebuild-plan math, silence interval mapping, identity tests, freshness & action-locking tests, client safety, panel rendering |
| Python tests | `apps/ai-engine\tests` (pytest, 95 tests) | Engine token management (`test_engine_token.py`), silence analyzer, Amharic processor, caption segmenter, canonical pipeline (no fabricated word timings), security validation (symlink/UNC/reserved names), health endpoint, regressions |

### Level 2 — Mocked Premiere integration tests (green)

`apps/premiere-plugin/src/premiere/timeline.transaction.test.ts` — uses controlled mocks for:

- `verifyPlanFreshness` — stale plan rejection (moved/trimmed clip, missing track, linked drift)
- Atomic transaction pattern (`executeTransaction` with named "YeneCut: Remove Silence")
- Multi-instance isolation (same-source-media separation)
- Project action locking contract (all action factories invoked inside `lockedAccess`)

### Level 3 — Real Premiere host tests (manual, NOT RUN)

`docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md` — all 14 LIV validation tests (LIV-01…LIV-14): manifest load, clip resolution, silence markers, marker cleanup, clip-level isolation, atomic undo, frame accuracy across frame rates, Amharic captions, font rendering, error recovery, compatibility panel, duplicate-instance guard, speed-ramp guard, and rebuild duration verification. **Each row is marked "NOT TESTED" without a live host.** Run on real installations before production release.

---

## 4. Release Process

### 4.1 Before release

1. Run `setup-yenecut.ps1` (clean state).
2. Run `scripts\windows\run-tests.ps1` — both suites green.
3. Run `npm run build --prefix apps\premiere-plugin` — manifest + assets validate.
4. Verify `PREMIERE_COMPATIBILITY.md` matches current `@adobe/premyrepro` typings (update "Since" versions if Adobe released new APIs).
5. Verify `INSTALLATION.md`, `USER_GUIDE.md`, `TROUBLESHOOTING.md`, `RELEASE_CHECKLIST.md` are accurate.

### 4.2 Build the package

```powershell
.\scripts\windows\package-distribution.ps1
```

Produces:

- `YeneCut-AI.ccx` — the user package
- `YeneCut-AI-Windows-Package.zip` — full distribution (plugin, scripts, installer, docs)

### 4.3 Release checklist

- [ ] All docs updated (`README.md`, `INSTALLATION.md`, `USER_GUIDE.md`, `DEVELOPMENT.md`, `PREMIERE_COMPATIBILITY.md`, `TROUBLESHOOTING.md`, `RELEASE_CHECKLIST.md`)
- [ ] Package version bumped (`apps\premiere-plugin\package.json`, `apps\ai-engine\app\config.py`)
- [ ] `PREMIERE_COMPATIBILITY.md` version matrix accurate
- [ ] Tests: Level 1 green, Level 2 green, Level 3 manual matrix executed and recorded
- [ ] Known limitations documented honestly

### 4.4 Post-release

- Push tag + release notes (GitHub Releases)
- Update the marketplace listing if applicable

---

## 5. Security Model (Summary)

- **Token auth:** every API call to the engine sends `X-YeneCut-Token`. Engine generates a random token on first start (persisted in `%LOCALAPPDATA%\YeneCut\engine-credentials.json`); users paste it into the plugin Settings tab. **No development credentials as production defaults** (see `test_persisted_token_file_has_no_placeholder_default`).
- **Path sandboxing:** absolute paths only, allowed media/font/output extensions, signature validation (RIFF/WAVE, ID3, MP4 `ftyp`, …), UNC/device/junction rejection, symlink rejection, optional `YENECUT_MEDIA_ROOT` restriction.
- **Token privacy:** never logged, never returned in responses (`is_token_configured()` exposes only a boolean via `/health`), never leaked via error messages.
- **Subprocess safety:** FFmpeg runs via `subprocess.Popen` with argument lists (no shell), timeouts, and cleanup.

See `docs/security/SECURITY.md` (existing, to be refreshed before release) and `SECURITY.md`'s sibling `TROUBLESHOOTING.md` for ops procedures.
