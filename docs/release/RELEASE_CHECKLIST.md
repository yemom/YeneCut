# YENECUT AI — PRODUCTION RELEASE GATE CHECKLIST

**Target Release:** v0.2.0  
**Release Readiness Gate:** STRICT GO / NO-GO  

---

## Strict Go / No-Go Criteria

| Category | Gate Criterion | Verification Method | Status |
| :--- | :--- | :--- | :--- |
| **Security** | Default-deny media & output path authorization, UNC/device/reserved/symlink/junction rejection | `apps/ai-engine/tests/test_security_paths.py` & `test_regressions.py` | **AUTOMATED PASS** |
| **Security** | Loopback binding strictly on `127.0.0.1` + `X-YeneCut-Token` auth | `uvicorn` config & auth tests | **AUTOMATED PASS** |
| **Data Safety** | Selected clip isolation & multi-segment rebuild verification | `timeline.rebuild.test.ts` & `premiere.client.test.ts` (mocked host) | **MOCKED PASS / LIVE NOT TESTED** |
| **Data Safety** | Single named `executeTransaction` & `lockedAccess` action creation | `timeline.transaction.test.ts` exercising `applySilenceCuts()` via `PremiereTimelineHostAdapter` | **MOCKED PASS / LIVE NOT TESTED** |
| **Accuracy** | Timebase conversion (`254016000000` tick clock) & short-silence accounting | `timebase.test.ts` & `timeline.rebuild.test.ts` | **AUTOMATED PASS** |
| **Typography** | Ge'ez fonts licensed under OFL-1.1 and validated | `fonts.json` audit and `test_fonts.py` | **AUTOMATED PASS** |
| **ASR / Captions** | Canonical SRT/VTT/Premiere JSON without fabricated word timestamps | `test_captions.py` & `test_regressions.py` | **AUTOMATED PASS** |
| **Hygiene** | Git working tree clean of `.refact/`, `.ccx`, `.zip`, `.pyc` | `git status` check | **PENDING FINAL CHECK** |
| **Automated Tests** | TypeScript (`vitest`) + Python (`pytest`) + typecheck + build | `npm run typecheck:plugin`, `npm run build`, `npm test` | **SEE `docs/testing/TESTING.md`** |
| **Host Integration** | Live Adobe Premiere Pro session execution (LIV-01 through LIV-19) | `docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md` | **NOT TESTED** |

---

## Release Recommendation Gate Decision

- [ ] **PRODUCTION READY (Full Public Release):** Blocked until live Premiere Pro host validation (`LIV-01` through `LIV-19`) and human-reviewed real-audio evaluation are completed.
- [ ] **RELEASE CANDIDATE (Automated Checks Only):** Automated unit tests, mocked host integration tests, typecheck, and build pass; live-host Premiere Pro testing remains `NOT TESTED`.
