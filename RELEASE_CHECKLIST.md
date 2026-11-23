# YeneCut AI — Release Checklist

Use this checklist before cutting a release (beta or production). All items are ordered; release is blocked if any item is unchecked.

---

## 1. Code & Build Verification

- [ ] `setup-yenecut.ps1` passes cleanly on a clean checkout (FAIL: 0).
- [ ] `npm run build --prefix apps\premiere-plugin` succeeds; `dist\manifest.json` + assets validate (`scripts\validate-build.mjs`).
- [ ] `npm run typecheck --prefix apps\premiere-plugin` — no errors.
- [ ] `npm test --prefix apps\premiere-plugin` — all vitest tests green (see `docs/testing/TESTING.md`).
- [ ] Python: `& 'apps\ai-engine\.venv\Scripts\python.exe' -m pytest apps\ai-engine\tests -q --rootdir=apps\ai-engine` — all tests green.
- [ ] `npm run build` (root) — workspace build works.
- [ ] `scripts\windows\check-prerequisites.ps1` — no FAILs on a clean machine.

## 2. Real Host Verification (Manual — Level 3)

Follow `docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md` (all 14 LIV validation tests: LIV-01 … LIV-14) on **real Adobe Premiere Pro** installations and record results in the test matrix:

| Test ID | Area | Result | Exact Host Versions | Date | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| LIV-01 | Plugin loading | | | | |
| LIV-02 | Clip resolution | | | | |
| LIV-03 | Silence markers | | | | |
| LIV-04 | Marker cleanup | | | | |
| LIV-05 | Clip-level isolation | | | | |
| LIV-06 | Atomic undo | | | | |
| LIV-07 | Frame accuracy | | | | |
| LIV-08 | Amharic captions | | | | |
| LIV-09 | Font rendering | | | | |
| LIV-10 | Error recovery | | | | |
| LIV-11 | Compatibility panel | | | | |
| LIV-12 | Duplicate-instance guard | | | | |
| LIV-13 | Speed-ramp guard | | | | |
| LIV-14 | Verify rebuild duration | | | | |

Every test must be marked **PASS**, **PARTIAL**, or **NOT TESTED** — never PASS without a real host result.

## 3. Documentation Verification

- [ ] `README.md` — accurate quick start, install, usage, 202 automated tests, Node 20.19+/22.12+.
- [ ] `INSTALLATION.md` — accurate commands, paths, flows, Node 20.19+/22.12+.
- [ ] `USER_GUIDE.md` — matches the actual plugin UI (Home/Silence/Captions/Fonts/Presets/Settings/Help/About).
- [ ] `DEVELOPMENT.md` — matches actual scripts, root `npm run build`, and test commands.
- [ ] `docs/compatibility/PREMIERE_COMPATIBILITY.md` — version matrix matches `@adobe/premierepro` v27.0.0 typings + Adobe docs; honest about NOT TESTED; documented 254,016,000,000 tick clock.
- [ ] `TROUBLESHOOTING.md` — every error message in the app appears in this doc (run through `App.tsx` errors).
- [ ] `RELEASE_CHECKLIST.md` — this file.
- [ ] Doc claims match actual behavior (no "feature works" text for stubs).

## 4. Security Verification

- [ ] No dev credentials as production defaults (`test_persisted_token_file_has_no_placeholder_default`).
- [ ] Token never logged (grep for `token` prints in `apps/ai-engine\app\config.py` — none; `verify_token` compares only).
- [ ] `.env.example` — no real tokens committed (review diff).
- [ ] FFmpeg subprocess uses arg lists (no shell).
- [ ] Allowed path sandboxing unchanged (tests pass: symlink, UNC, device names, reserved names).

## 5. Version Numbers

- [ ] `apps\premiere-plugin\package.json` — version bumped (e.g., 0.2.0).
- [ ] `apps\ai-engine\app\config.py` — `app_version` bumped.
- [ ] `apps\premiere-plugin\public\manifest.json` — `manifestVersion` + `host.minVersion` — verify against Adobe (do not overstate).
- [ ] `README.md` version badge updated.

## 6. Packaging

- [ ] `scripts\windows\package-distribution.ps1` — produces `YeneCut-AI.ccx` and `YeneCut-AI-Windows-Package.zip`; both files verify (size, manifest presence inside zip).
- [ ] Package includes: plugin dist, scripts, installer, docs, ai-engine app code, requirements.txt.
- [ ] `installer\inno-setup\yenecut.iss` — matches new dist structure.

## 7. Release Notes & Post-Release

- [ ] Release notes written: features, fixes, breaking changes, known limitations.
- [ ] Known limitations documented honestly (e.g., "frame-rate fallback on 25.6–26.1.x NOT TESTED").
- [ ] GitHub release created; tag pushed (`v0.2.0` format).

## 8. Sign-off

- [ ] All checklist items complete.
- [ ] Primary owner signature: ___________________
