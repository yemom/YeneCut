# YeneCut AI — Troubleshooting Guide

Common problems, causes, and solutions for YeneCut AI on Windows.

---

## 1. Plugin Won't Load or Panel Won't Open

**Symptom:** "YeneCut" is not in the Window → Extensions menu, or you see a load error.

| Possible cause | Solution |
| :--- | :--- |
| Adobe Premiere Pro is too old | Upgrade to **25.6 or newer** (manifest `minVersion`). YeneCut does not load on 24.x. |
| UXP Developer Tool not connected | Open UDT (Adobe Developer Tools) and check the connection — click **Refresh** in UDT. |
| Plugin was never loaded | In UDT: click **Add Plugin → Add Source Code** → select the folder containing `apps\premiere-plugin\public\manifest.json` → click **Load**. |
| Load & Watch sync issue | In UDT, click **Reload** after code changes; the panel also has a reload button in the top-right menu. |
| Corrupted plugin cache | In UDT: right-click the plugin → **Remove**, then re-add and reload. |
| Stale dist/ | Run `.\setup-yenecut.ps1` or `npm run build --prefix apps\premiere-plugin`. |

**Where to see errors:** UDT → **Debugger** (console) — look for `[YeneCut]` messages. Panel errors appear in the panel itself; press F2 in Premiere if the panel is hidden.

---

## 2. AI Engine Issues

### "Engine Disconnected" / "AI Engine unavailable"

**Cause:** The FastAPI engine is not running or not reachable.

| Fix | Command |
| :--- | :--- |
| Start the engine | `.\start-yenecut.ps1` |
| Check health manually | `Invoke-RestMethod -Uri http://127.0.0.1:8765/health` |
| Check port | `Get-NetTCPConnection -LocalPort 8765 -State Listen` |

### "Engine did not report healthy within 60s"

**Cause:** Slow start, missing venv, or port conflict.

1. Check `apps\ai-engine\logs` for errors.
2. Ensure the venv exists: `.\setup-yenecut.ps1` (recreates if missing).
3. If port 8765 is in use by another app, set a different port: `.\start-yenecut.ps1 -Port 8765` — actually the script uses the token's port from the credentials file. Kill the other process or change the token's port in `%LOCALAPPDATA%\YeneCut\engine-credentials.json`.

### 401 Unauthorized from the engine

**Cause:** The plugin's token doesn't match the engine's token.

1. Open the plugin panel → **Settings** tab.
2. Look at "Token not set" or paste the token from `%LOCALAPPDATA%\YeneCut\engine-credentials.json` into the token field, then **Save & Connect**.
3. Alternatively, re-run `.\setup-yenecut.ps1` and `.\start-yenecut.ps1`.

> Note: The engine reads the credentials file automatically at startup, so **run setup and start in order**, and don't change the token file after starting the engine.

### Transcription takes forever / fails

**Cause:** `faster-whisper` not installed or no internet for the first model download.

1. Re-run `.\setup-yenecut.ps1` (installs `faster-whisper`).
2. Ensure internet is available (the first run downloads the model — ~250 MB).
3. If the model is already cached, try `small` or `base` instead of `medium`.

### Out of memory during transcription

**Cause:** Long audio + large model on a memory-constrained machine.

1. Use a smaller model: select `tiny` or `base` (instead of `small`/`medium`) in the plugin.
2. Split long audio into shorter clips (Whisper chunking is enabled but memory still grows).

### `ffmpeg` errors ("non-WAV media unsupported")

**Cause:** FFmpeg not on PATH.

1. Install FFmpeg: `.\scripts\windows\setup-ffmpeg.ps1` (uses winget), or download manually.
2. Restart your shell so PATH refreshes.
3. Re-run `.\scripts\windows\check-prerequisites.ps1` to verify.

---

## 3. Timeline Editing Issues

### "Duplicate instance of source media…" (safety refusal)

**Cause:** Another timeline clip uses the same source media at a different position.

1. Duplicate the timeline clip you want to edit.
2. Select the duplicate and try again.
3. Or edit the other instance manually.

### "Clip overlaps another clip on track"

**Cause:** Another clip occupies the timeline range.

1. Move or trim the overlapping clip first.
2. Use **Ripple Edit** in Premiere for affected timelines.

### "Selected clip has a non-standard playback speed"

**Cause:** The clip is speed-ramped, reversed, or a nested sequence.

1. Reset speed to 100% or render/replace the clip, then retry.
2. Open the nested sequence and select the underlying clip instead.

### "Stale EditPlan rejected: Target clip was moved…"

**Cause:** The timeline changed between analysis and apply.

1. Re-select the clip and **re-analyze** audio.
2. Click **Apply Selected Cuts** again promptly.

### "No silence regions overlap the selected clip after frame-alignment"

**Cause:** Silences fell outside the clip boundaries or are too short.

1. Widen detection: lower the "Min silence (s)" to 0.2, raise sensitivity.
2. Verify the selected clip matches the one you analyzed (check "Target Clip" banner).

### Silence cuts applied but timeline looks unchanged

**Check:**
1. The result message says "Rebuilt N clip(s)" and "Timeline verified after edit."
2. Zoom into the timeline — the clip duration should be shorter.
3. Press Ctrl+Z — if nothing happens, verify you're in the right sequence/track.

---

## 4. Captions & Subtitles

### "No captions to export yet. Transcribe first."

**Cause:** Clicked Export before generating captions.

**Fix:** Go to **Captions** tab → **Generate Captions**.

### "Native transcript insertion isn't available for this clip."

**Cause:** The selected clip doesn't support native transcript insertion (not an audio clip, or an older host without `Transcript.importFromJSON`).

**Fix:** Export SRT → import into Premiere's Text panel via **Window → Text**.

### Amharic text shows as tofu/boxes or wrong glyphs

**Fix:**
1. Install/verify an Somali Ethiopian font (Noto Sans doctopus is recommended).
2. Install the font via **Settings → Apps → Installed Fonts** (double-click the `.ttf`).
3. In Premiere, open **Essential Graphics** → select the caption → pick the Ethiopian font.
4. In the panel, use **Fonts → Validate in Premiere** to check system visibility.

### Subtitle lines too long / cut off

**Fix:** Reduce "Whisper Model"? No — captions formatting uses the **Presets** tab: lower `max_chars_per_line` (e.g., 25–30 for mobile, 40–44 for desktop) and `max_lines` (1 for single-line text).

### Timestamps drift / captions out of sync

**Fix:** Use **Captions → Insert into Premiere** for native transcript insertion, which uses real word timestamps from the engine. For SRT, verify the `start`/`end` fields; Amharic punctuation is preserved, so we don't alter timing.

---

## 5. Frame Rate Issues

### Wrong cut timing on older hosts (25.6–26.1.x)

**Cause:** `getVideoFrameRate()` requires 26.2+; the fallback uses `getTimebase()` semantics, which we normalize via the Adobe tick clock.

**Verification:** On the **Home** tab, check the **Adobe Version** card. If below 26.2, expect the fallback path; use your timeline's frame rate to validate by applying a cut and measuring.

### Cuts not snapping to frame boundaries

**Fix:** Use 25.6+ (required by manifest); ensure the timeline has a known frame rate (25/29.97/23.976).

---

## 6. How to Collect Diagnostic Information (for Support)

When reporting a bug, gather:

1. **Exact versions:** Adobe Premiere Pro version, UXP runtime version (Home tab), plugin version, UDT version.
2. **Screenshot of:**
   - Home tab (Adobe Version, Plugin Version, Compatibility card)
   - The error/message where the problem occurs
3. **Reproduction steps:** exact sequence of clicks (e.g., select clip → Silence → Analyze Audio → Apply Selected Cuts).
4. **File logs:** Paste contents of `apps\ai-engine\logs` (if exists), or paste console output from UDT Debugger.
5. **Media details:** clip name, duration, track, frame rate, source media path (Home tab shows target clip).

---

## 7. Emergency Recovery

### Plugin crashes or hangs

1. Press **F2** → right-click YeneCut → **Remove**.
2. Re-add via UDT → **Load**.
3. Or: close/restart Adobe Premiere Pro.

### Engine stuck

```powershell
.\stop-yenecut.ps1
.\start-yenecut.ps1
```

### Reset everything (troubleshooting)

```powershell
.\stop-yenecut.ps1
.\installer\uninstall.ps1 -RemoveData    # removes extension, shortcuts, credentials
.\setup-yenecut.ps1
.\start-yenecut.ps1
```

Note: `-RemoveData` deletes `%LOCALAPPDATA%\YeneCut\engine-credentials.json` — you must re-pair the plugin (paste the new token from that file after restart).

### Project data (no data loss risk)

Silence cuts are undoable via Ctrl+Z. If you accidentally applied a cut you didn't want, immediately press **Ctrl+Z** in Premiere. The rebuild pipeline uses non-ripple removal + reinsertion, so the original clip content is intact before the transaction.
