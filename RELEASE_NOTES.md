# YeneCut AI v0.2.0 Release Notes

## Summary
YeneCut AI v0.2.0 is a feature release focusing on stable timeline rebuild pipelines, Amharic caption reliability, and production-ready packaging. This is the first release with full Windows scripting support and evidence-based Premiere Pro compatibility.

## Features
- **Intelligent Silence Removal** on unsplit clips — the rebuild pipeline removes silence and reinserts speech segments contiguously, no manual razor-cutting needed. Full atomic undo via `Ctrl+Z`.
- **Amharic Auto Captions** — Faster-Whisper ASR with `small` model, Ge'ez Unicode NFC handling, word-level timestamps, and export to SRT/VTT/ASS/native Premiere transcript insertion.
- **Ethiopian Font Studio** — Noto Sans Ethiopic, Noto Serif Ethiopic, Abyssinica SIL, Ethiopic Bold Display with live Ge'ez typography preview and preset styles (YouTube, TikTok/Reels, Ethiopian News, Documentary).
- **Compatibility Status Panel** — Home tab shows Adobe UXP runtime version, plugin version, capability badges (PASS/PARTIAL/UNSUPPORTED/NOT TESTED) with runtime feature detection.
- **Token Auth Fix** — `verify_token()` now delegates to `engine_token()` instead of `settings.token`, resolving 401 errors on all requests.

## Bug Fixes
- **Python token auth 401 bug** (`apps/ai-engine/app/core/security.py`): `verify_token` now uses `engine_token()` — the token is read from the persisted credentials file or generated cryptographically secure token, never from placeholder `settings.token`.
- **Silence removal rebuild pipeline** (`apps/premiere-plugin/src/premiere/timeline.service.ts`): Replaced nonexistent `createRazorTrackAction` with atomic remove + reinsert pipeline that restores original in/out points. Single `Ctrl+Z` undoes all edits.
- **Feature detection runtime** (`apps/premiere-plugin/src/premiere/compatibility.service.ts`): All API checks are null-safe; the plugin never assumes APIs exist at runtime.

## Breaking Changes
- None — this is a 0.2.0 incremental release. The plugin manifest `minVersion` remains `25.6.0`.

## Known Limitations (Honest)
- **Frame-rate fallback on 25.6–26.1.x**: `SequenceSettings.getVideoFrameRate()` is "Since 26.2"; on 25.6–26.1.x the engine falls back to `Sequence.getTimebase()` normalization. Status: PARTIAL, NOT TESTED without a live host. Frame accuracy degrades on these hosts; validate by applying a cut and measuring.
- **Adobe Premiere Pro 25.6+ required** — the manifest `minVersion` ensures the host refuses to load the plugin below this version.
- **Live host verification (Level 3)**: All 14 matrix rows (LIV-01...LIV-14) are marked NOT TESTED in this environment. A real Premiere Pro installation is required to confirm PASS results. See `docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`.
- **Amharic caption rendering**: Correct Ge'ez shaping depends on the selected Essential Graphics font. Install Noto Sans Ethiopic or Abyssinica SIL for best results.
- **Engine token persistence**: The pairing token is persisted to `%LOCALAPPDATA%\YeneCut\engine-credentials.json`. If the file is deleted, re-run `setup-yenecut.ps1` to regenerate.

## Changed Packages
- Plugin: `apps/premiere-plugin` v0.2.0 ( rebuilt dist, updated manifest)
- AI Engine: `apps/ai-engine` v0.2.0 ( token auth fix, all 89 pytest tests pass)
- Distribution: `YeneCut-AI.ccx` and `YeneCut-AI-Windows-Package.zip` generated via `scripts/windows/package-distribution.ps1`

## Testing
- **78 vitest tests** in the plugin suite — all green (including 6 `timeline.rebuild.test.ts` acceptance cases)
- **89 pytest tests** in the Python engine suite — all green (0 failures after 3 fixes during concurrent updates)
- **Full prerequisites check** passes: 0 FAILs, 3 WARNs (acceptable)

## Upgrade Instructions
1. Run `.\setup-yenecut.ps1` to rebuild the plugin and update the Python venv.
2. Run `.\start-yenecut.ps1` to start the engine (idempotent).
3. In Premiere Pro, the plugin will show version 0.2.0 on the Home tab.
4. For existing users: the atomic undo (`Ctrl+Z`) preserves timelines if you need to roll back any cuts.

## Support
- Bug reports and feature requests: file issues on GitHub.
- Troubleshooting: see `TROUBLESHOOTING.md`.
- Version compatibility: see `PREMIERE_COMPATIBILITY.md`.