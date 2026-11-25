# REAL ADOBE PREMIERE PRO INTEGRATION VALIDATION PLAN

**Document Status:** LIVE HOST TEST PLAN (manual, Level 3)  
**All rows are currently NOT TESTED — execute on real installations before production release.**  
**Supported range per Adobe docs:** Premiere Pro 25.6+ (min), 27.0+ (current; UXP 9.4, `@adobe/premierepro` v27.0.0).  
**Environment:** Windows 11 Pro, test date recorded per row.

> **Testing Levels:**
> 1. **Automated Unit Tests** (`vitest` / `pytest`): pure logic, timebase math, short-silence accounting, filesystem security, caption pipelines.
> 2. **Mocked Host Integration Tests** (`vitest` with `PremiereTimelineHostAdapter` / mocked sequence): exercises `applySilenceCuts()` transaction orchestration and `verifyRebuildResult()` against simulated Premiere objects.
> 3. **Live-Host Tests (this document — LIV-01 through LIV-19):** manual verification inside a real Adobe Premiere Pro session. Never label a live-host row `PASS` without real host evidence.

---

## 1. Test Matrix

| Test ID | Area | Test Procedure | Expected Outcome | Live Result | Host Versions | Date | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **LIV-01** | Manifest & Load | Load `apps\premiere-plugin\dist\manifest.json` in UDT. Open **Window → UXP Plugins → YeneCut AI**. | Panel opens without console errors; UI renders. | NOT TESTED | PP | | |
| **LIV-02** | Clip Resolution | Select an interview clip on V1/A1. Check Dashboard. | Clip name, timeline in/out, media path, track index display accurately. | NOT TESTED | PP | | |
| **LIV-03** | Silence Markers | Run silence analysis + click "Preview as Markers". | Comment markers added across silence intervals; media clips NOT modified. | NOT TESTED | PP | | |
| **LIV-04** | Marker Cleanup | Click "Clear Markers". | Only YeneCut preview markers removed; user markers preserved. | NOT TESTED | PP | | |
| **LIV-05** | Clip-Level Isolation | Place B-roll on V2 overlapping interview silence. Click "Confirm Apply Cuts". | Interview silence collapsed out; B-roll on V2 remains intact; multi-segment rebuild verified. | NOT TESTED | PP | | |
| **LIV-06** | Single-Step Undo | Press `Ctrl+Z` after applying cuts. | Entire rebuild reverses in a single Premiere undo step (per `executeTransaction` grouping). | NOT TESTED | PP | | |
| **LIV-07** | Frame Accuracy | Test across 23.976, 24, 25, 29.97, 50, and 59.94 fps sequences. | Cuts snap to frame boundaries without drift. | NOT TESTED | PP | | |
| **LIV-08** | Amharic Captions | Transcribe Amharic audio clip; insert transcript or export SRT. | Ge'ez characters render correctly in Premiere Text panel. | NOT TESTED | PP | | |
| **LIV-09** | Font Rendering | Apply Noto Sans Ethiopic / Abyssinica SIL in Essential Graphics. | Subtitle styles display Ethiopic punctuation (`፡`, `።`) without fallback boxes. | NOT TESTED | PP | | |
| **LIV-10** | Error Recovery | Disconnect engine or select empty sequence. | Sanitized error banner appears; UI doesn't freeze. | NOT TESTED | PP | | |
| **LIV-11** | Compatibility Panel | Open Home tab. Check "Adobe Premiere Pro Status". | Host version, UXP runtime, plugin version, capability badges, warnings display correctly. | NOT TESTED | PP | | |
| **LIV-12** | Duplicate-Instance Guard | Duplicate a clip on the same track, try silence removal on the original. | Safe refusal: "Duplicate instance of source media..." message; other instance untouched. | NOT TESTED | PP | | |
| **LIV-13** | Speed-Ramp Guard | Select speed-ramped or reversed clip, apply cuts. | Safe refusal with explanation; timeline untouched. | NOT TESTED | PP | | |
| **LIV-14** | Verify Rebuild | After LIV-05, verify all inserted segments and new clip duration = original − cuttable silence. | Every segment verified on timeline; duration matches Edit Plan. | NOT TESTED | PP | | |
| **LIV-15** | Real-Audio VAD Evaluation | Run silence analysis on real Amharic clips (clean, noisy, low-volume, background music, natural pauses) per `docs/testing/REAL_AUDIO_EVALUATION.md`. | Natural short pauses (< `min_silence_duration`) preserved; speech precision/recall recorded. | NOT TESTED | PP + AI Engine | | |
| **LIV-16** | Caption Consistency | Export SRT, VTT, and Premiere JSON from the same transcribed clip. | All three formats derive from canonical transcript; real word timestamps preserved without fabrication when supplied. | NOT TESTED | PP + AI Engine | | |
| **LIV-17** | Windows Filesystem Security | Test Premiere-selected clip authorization, unapproved path denial, UNC/device/reserved/junction rejection, and output export root enforcement. | Selected clip authorizes via `X-YeneCut-Token`; unapproved/unsafe paths are denied. | NOT TESTED | PP + AI Engine | | |
| **LIV-18** | Engine Health & Token Auth | Start engine, check `/health` and Settings "Test Connection", and test missing/invalid `X-YeneCut-Token`. | `/health` returns `status=ok`; unauthenticated API calls return `401`. | NOT TESTED | PP + AI Engine | | |
| **LIV-19** | Minimum-Version Detection | Inspect host version detection on Premiere 25.6+ and (if available) pre-25.6 host. | Host version < 25.6 triggers explicit incompatibility warning; 25.6+ reports supported. | NOT TESTED | PP | | |

**Legend:** PP = Adobe Premiere Pro version actually installed during the test.

---

## 2. Evidence Collection

For every test, record:

- **Exact Premiere Pro version** (from Help → About Premiere Pro, and the plugin's Adobe Version card).
- **UXP runtime version** (plugin's About tab).
- **UDT version** (About in Adobe UXP Developer Tool).
- **Windows version** (Settings → System).
- **Test date & time.**
- **Test result:** `PASS` / `PARTIAL` / `NOT TESTED` / `FAIL` (with reason).
- **Evidence:** screenshots of the timeline before/after, console log excerpts from UDT Debugger, plugin panel screenshots, engine `/health` response (`http://127.0.0.1:8765/health`).
- **Known issues.**

---

## 3. Execution Steps

1. **Prepare media:** Create test clips with known speech/silence (e.g., a 60s clip with silence at 15–20s and 35–40s, plus real Amharic samples). Record expected durations.
2. **Start the engine:** `.\start-yenecut.ps1` — verify `GET /health` returns `status=ok`.
3. **Load plugin:** In UDT, **Add Plugin...** → select `apps\premiere-plugin\dist\manifest.json` → **Load**. In Premiere Pro: **Window → UXP Plugins → YeneCut AI**.
4. **Run LIV-01…LIV-19 in order**, updating the matrix above as you go.
5. **Record results** in the matrix + fill the Evidence section above.
6. **Sign off:** Complete `RELEASE_CHECKLIST.md` §2.
