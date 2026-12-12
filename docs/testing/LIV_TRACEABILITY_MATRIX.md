# Premiere Pro LIV-01…LIV-19 Traceability Matrix

**Execution environment:** no Adobe Premiere Pro installation was found on
`C:\Program Files\Adobe` (only Creative Cloud Experience/Common). UXP host APIs
cannot be executed from Chrome or pytest, so **every host scenario is BLOCKED**.
Status values are limited to PASS / FAIL / BLOCKED / NOT RUN.

The authoritative steps and expected behavior live in
[`PREMIERE_PRO_VALIDATION_PLAN.md`](PREMIERE_PRO_VALIDATION_PLAN.md). Evidence
must be recorded there (host version, date, screenshots/log excerpts).

| Test ID | Feature | Preconditions | Expected behavior (per existing plan) | Automation feasibility | Execution status | Evidence |
|---|---|---|---|---|---|---|
| LIV-01 | Manifest & plugin load | Premiere Pro 25.6+, UDT, `dist/manifest.json` | Panel opens without console errors and renders | Manual (UDT loads plugin) | **BLOCKED** | None |
| LIV-02 | Clip resolution | Project + sequence + selected timeline clip | Clip name, timeline in/out, media path, track index accurate | Manual (selection UI) | **BLOCKED** | None |
| LIV-03 | Silence markers | Analyzed clip with regions | Comment markers added; media unmodified | Manual | **BLOCKED** | None |
| LIV-04 | Marker cleanup | YeneCut preview markers + user markers | Only YeneCut markers removed | Manual | **BLOCKED** | None |
| LIV-05 | Clip-level isolation | Interview on V1/A1, B-roll on V2 | Only target clip rebuilt; B-roll intact | Manual | **BLOCKED** | None |
| LIV-06 | Single-step undo | Edit applied | One Ctrl+Z reverses the whole rebuild | Manual (undo is host state) | **BLOCKED** | None |
| LIV-07 | Frame accuracy | Sequences at 23.976/24/25/29.97/50/59.94 | Cuts snap to frame boundaries without drift | Manual; math covered by unit tests | **BLOCKED** | Unit-timebase evidence only |
| LIV-08 | Amharic captions | Amharic audio clip | Ge'ez renders correctly in Premiere Text panel | Manual + human review | **BLOCKED** | None |
| LIV-09 | Font rendering | Ethiopic font installed | Ethiopic punctuation renders without fallback boxes | Manual + visual | **BLOCKED** | None |
| LIV-10 | Error recovery | Engine stopped / empty sequence | Sanitized error banner; UI does not freeze | Manual | **BLOCKED** | Chrome E2E covers disconnected state only |
| LIV-11 | Compatibility panel | Panel open | Host/UXP/plugin versions and capability badges correct | Manual | **BLOCKED** | None |
| LIV-12 | Duplicate-instance guard | Same media twice on one track | Safe refusal with clear message; other instance untouched | Manual | **BLOCKED** | Unit tests cover the guard logic |
| LIV-13 | Speed-ramp guard | Speed-ramped or reversed clip selected | Safe refusal; timeline untouched | Manual | **BLOCKED** | Unit tests cover the guard logic |
| LIV-14 | Verify rebuild | After LIV-05 | Every inserted segment verified; duration = original − cuttable silence | Manual | **BLOCKED** | Mocked-host verification tests only |
| LIV-15 | Real-audio VAD evaluation | Human-reviewed Amharic clips | Pauses preserved; precision/recall recorded | Semi-automated via `scripts/evaluate_real_audio.py`, needs dataset | **BLOCKED** | No human-reviewed corpus |
| LIV-16 | Caption consistency | Transcribed clip | SRT/VTT/Premiere JSON agree; no fabricated word times | Automated (pytest) + manual host import | **BLOCKED** (host part) | Python canonical-pipeline tests pass |
| LIV-17 | Windows filesystem security | Token, selected media, output root | Selected path authorized; unsafe/unapproved paths denied | Automated (pytest) for engine; manual for Premiere selection | **BLOCKED** (host part) | `test_security_paths.py` passes |
| LIV-18 | Engine health & token auth | Engine running | `/health` ok; missing/invalid token → 401 | Automated (pytest + Chrome E2E) | **BLOCKED** (host part) | Python + E2E token-isolation tests pass |
| LIV-19 | Minimum-version detection | Premiere 25.6+ and pre-25.6 if available | <25.6 explicit incompatibility; 25.6+ supported | Manual (requires host versions) | **BLOCKED** | None |

## Automation boundary

- **Automated in this repository:** timeline math, frame-rate conversion, rebuild
  planning, source in/out verification, transaction orchestration against a
  mocked host, canonical subtitle export, engine security, and Chrome UI E2E.
- **Not automatable without Premiere Pro:** manifest loading, real UXP object
  behavior, transaction/undo semantics, marker behavior in the UI, font
  rendering in the Premiere text renderer, and host-version detection.
- **Never acceptable as a substitute:** browser mocks or Chrome E2E labeled as
  Premiere host validation.
