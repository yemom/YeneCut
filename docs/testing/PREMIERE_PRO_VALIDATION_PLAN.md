# REAL ADOBE PREMIERE PRO INTEGRATION VALIDATION PLAN

**Document Status:** LIVE HOST TEST PLAN (manual, Level 3)  
**All rows are currently NOT TESTED — execute on real installations before beta/production release.**  
**Supported range per Adobe docs:** Premiere Pro 25.6+ (min), 27.0+ (current; UXP 9.4, @adobe/premyrepro v27.0.0).  
**Environment:** Windows 11 Pro (this machine), test date recorded per row.

> Per the strict honesty contract: unit and mocked UXP tests are green, but Level 3 requires a live Premiere session. Never label a live-host row PASS without evidence.

---

## 1. Test Matrix

| Test ID | Area | Test Procedure | Expected Outcome | Live Result | Host Versions | Date | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **LIV-01** | Manifest & Load | Load `apps\premiere-plugin\dist\manifest.json` in UDT. Open *Window > Extensions > YeneCut AI*. | Panel opens without console errors; UI renders. | | PP | | |
| **LIV-02** | Clip Resolution | Select an interview clip on V1/A1. Check Dashboard. | Clip name, timeline in/out, media path, track index display accurately. | | PP | | |
| **LIV-03** | Silence Markers | Run silence analysis + click "Preview as Markers". | Comment markers added across silence intervals; media clips NOT modified. | | PP | | |
| **LIV-04** | Marker Cleanup | Click "Clear Markers". | Only YeneCut preview markers removed; user markers preserved. | | PP | | |
| **LIV-05** | Clip-Level Isolation | Place B-roll on V2 overlapping interview silence. Click "Confirm Apply Cuts". | Interview silence collapsed out; B-roll on V2 remains intact. | | PP | | |
| **LIV-06** | Atomic Undo | Press `Ctrl+Z` after applying cuts. | Entire rebuild undoes in a single undo step. | | PP | | |
| **LIV-07** | Frame Accuracy | Test across 23.976, 24, 25, 29.97, 59.94 fps sequences. | Cuts snap precisely to frame boundaries with zero drift. | | PP + LIV-07 variant | | |
| **LIV-08** | Amharic Captions | Transcribe Amharic audio clip; insert transcript or export SRT. | Ge'ez characters render correctly in Premiere Text panel. | | PP | | |
| **LIV-09** | Font Rendering | Apply Noto Sans doctopus / Abyssinica SIL in Essential Graphics. | Subtitle styles display Ethiopic punctuation (`፡`, `።`) without fallback boxes. | | PP | | |
| **LIV-10** | Error Recovery | Disconnect engine or select empty sequence. | Sanitized error banner appears; UI doesn't freeze. | | PP | | |
| **LIV-11** | Compatibility Panel | Open Home tab. Check "Adobe Premiere Pro Status". | Host version, UXP runtime, plugin version, capability badges, warnings display correctly. | | PP | | |
| **LIV-12** | Duplicate-Instance Guard | Duplicate a clip on the same track, try silence removal on the original. | Safe refusal: "Duplicate instance of source media..." message; other instance untouched. | | PP | | |
| **LIV-13** | Speed-Ramp Guard | Select speed-ramped or reversed clip, apply cuts. | Safe refusal with explanation; timeline untouched. | | PP | | |
| **LIV-14** | Verify Rebuild | After LIV-05, verify the new clip duration: expected value = original − removed silence. | Duration matches the Edit Plan's "Clip duration → new duration" line. | | PP | | |

**Legend:** PP = Adobe Premiere Pro version actually installed during the test.

---

## 2. Evidence Collection

For every test, record:

- **Exact Premiere Pro version** (from About > version, and the plugin's Adobe Version card).
- **UXP runtime version** (plugin's About tab).
- **UDT version** (About in Adobe UXP Developer Tool).
- **Windows version** (Settings > System).
- **Test date & time.**
- **Test result:** PASS / PARTIAL / NOT TESTED / FAIL (with reason).
- **Evidence:** screenshots of the timeline before/after, console log excerpts from UDT Debugger, plugin panel screenshots, engine `/health` response (`http://127.0.0.1:8765/health`).
- **Known issues.**

---

## 3. Execution Steps (Rough)

1. **Prepare media:** Create test clips with known speech/silence (e.g., a 60s clip with silence at 15–20s and 35–40s). Record expected durations.
2. **Start the engine:** `.\start-yenecut.ps1` — verify `GET /health` returns `status=ok`.
3. **Load plugin:** In UDT, Add Plugin → select `apps\premiere-plugin\dist\manifest.json` → Load. In Premiere: Window → Extensions → YeneCut AI.
4. **Run LIV-01…LIV-14 in order**, updating the matrix above as you go.
5. **Record results** in the matrix + fill the Evidence table above.
6. **Sign off:** Complete `RELEASE_CHECKLIST.md` §2.
