# YeneCut AI — User Guide

Beginner-friendly guide for using YeneCut AI inside Adobe Premiere Pro. Everything below was verified against the plugin UI — see `docs/testing/TESTING.md` for the full test matrix.

---

## 1. Opening the Plugin

1. Launch **Adobe Premiere Pro** (25.6 or newer).
2. Open a project and a sequence.
3. Go to **Window → UXP Plugins → YeneCut AI** (or **Window → UXP Plugins (Beta) → YeneCut AI**).
   - If the panel doesn't appear, ensure the plugin is loaded in UDT (via `apps\premiere-plugin\dist\manifest.json`) or installed via Creative Cloud Desktop.

The panel opens on the **Home** tab. You should see:

- Dashboard: Project, Sequence, Frame rate, AI Engine status, Adobe version, Plugin version.
- Target Clip banner (when a clip is selected).
- AI Engine connection status.

> 💡 **First time?** You see a **Welcome** card with a quick start checklist.

---

## 2. Cutting Silence on an Unsplit Clip

**Goal:** A 60-second clip with silence at 15–20s and 35–40s should end up as a ~50-second clip with the speech compressed together — **no manual razor-cutting needed**.

### Step by step

1. Select the clip you want to edit on the timeline. (YeneCut targets the primary selection.)
2. Switch to the **Silence** tab.
3. Click **Analyze Audio** (uses the selected clip's media path). A progress status appears, then:
   - *Duration / Detected cuts / Removable* summary
   - The list of detected silence regions (with confidence)
   - The **Edit Plan** (speech segments with their new sequence times)
4. **Preview the plan (non-destructive):** Click **Preview as Markers** — sequence markers show where speech will go. Your clips are **not** modified. Click **Clear Markers** later to remove them (user markers are untouched).
5. **Review the plan:** The Edit Plan lists each speech segment, e.g. `0.00s – 15.00s`, `15.00s – 30.00s`, `30.00s – 50.00s` — and the clip duration `60.00s → 50.00s`.
6. **Confirm and apply:** Click **Confirm Apply Cuts**. YeneCut:
   - removes the original clip (ripple = off — the space opens up)
   - reinserts the trimmed speech segments contiguously at shifted positions
   - verifies the result on the timeline and reports what happened
   - all timeline mutations are grouped in a single `executeTransaction` for one-step **Ctrl+Z** undo (subject to live Premiere host verification)
7. Done — the timeline now has the silence removed.

### Safety guarantees (what YeneCut will and won't do)

| You asked for | YeneCut does |
| :--- | :--- |
| Cut silence on the selected clip | Removes silence **only from the selected clip** (by identity) |
| (B-roll / music / other tracks) | **Never touches them** — target-aware editing |
| Razor-cutting the clip first | **Not needed** — the rebuild pipeline works on unsplit clips |
| Speed-ramped or reversed clips | **Refuses safely** with an explanation |
| Adjustment layers / nested sequences | **Refuses safely** with an explanation |
| Multiple selected clips | Targets the primary clip; warns you |

> ⚠️ **If you get a "Duplicate instance of source media..." message**, YeneCut has found another instance of the same source clip on the timeline. Duplicate the timeline clip first, or edit the other instance manually.

### Tuning the detection

In the **Silence** tab you can adjust:

- **Threshold dB** — loudness below this counts as silence (default −40 dB).
- **Min silence (s)** — shorter silences are ignored.
- **Min speech (s)** — shorter speech is ignored.
- **Pre/Post padding (s)** — margin around speech when cutting.
- **Sensitivity** — detection aggressiveness (0–1).

Check the boxes:
- **Preserve breathing** (recommended) — keeps natural pauses.
- **Protect background music & B-roll** — audio on other tracks stays intact.
- **Preserve short pauses** — keeps brief pauses between sentences.

---

## 3. Creating Amharic & English Captions

**Goal:** Generate subtitles for a clip, edit the text, and insert them into Premiere.

### Step by step

1. Select the clip on the timeline (media path is auto-filled from the selection).
2. Switch to the **Captions** tab.
3. Choose **Language**:
   - `Amharic (አማርኛ)` — default; supported alongside English
   - `English`
   - `Auto detect` — the engine detects the language
4. Choose the **Whisper Model**:
   - `tiny` (fastest, least accurate)
   - `base`
   - `small` (recommended)
   - `medium` (highest accuracy, slowest)
5. Check **Keep word-level timestamps** (on by default — word timestamps are preserved and used for caption timing).
6. Click **Generate Captions** — the transcript appears with real timestamps (Amharic or English, per your choice).
7. **Edit the text:** click any segment's input and type — captions re-segment automatically.
8. **Export:** **Export SRT / VTT / ASS** — files are downloaded to your `Downloads` folder.
9. **Insert into Premiere:** **Insert into Premiere** — a native Transcript is created on the selected clip (works on many clips; if unsupported for the selected clip, it falls back to "Use 'Export SRT' and import into the Premiere Text panel").

### Caption notes

- **Amharic text is preserved** as-is (Ethiopic Unicode, NFC, punctuation `፡ ፥ ፤ ፦ ።` intact). Mixed Amharic/English is supported.
- **Word-level timestamps are real** — they come from the ASR engine. We never replace real timestamps with evenly-distributed estimates (unless you explicitly disable word timestamps before generating).
- Line breaks (`\n`) in captions are supported. Keep line length readable for screen readers.

---

## 4. Styling with Ethiopian Fonts

**Goal:** Style subtitles with a Ethiopian font.

1. Switch to the **Fonts** tab.
2. Choose a font from the dropdown (e.g., **Noto Sans Ethiopic**, **Noto Serif Ethiopic**, **Abyssinica SIL**, **Ethiopic Bold Display**).
3. Preview the sample text.
4. Click **Validate in Premiere** — the plugin checks the font is available to the system.
5. In Premiere, open **Essential Graphics** and apply the font — YeneCut ships style presets (see below).

> 💡 Ethiopian fonts are covered by Open Font License (OFL 1.1). Rendering them in Premiere Text panels requires the font to be installed (Windows: Settings → Apps → Installed Fonts, or just double-click the `.ttf` file).

### Subtitle Presets (Presets tab)

The **Presets** tab offers ready-made styles for different workflows:

| Preset | Best for |
| :--- | :--- |
| **YouTube Standard** | 16:9 videos, 2 lines, 42 chars/line |
| **TikTok & Reels (Vertical)** | 9:16 vertical short-form |
| **Ethiopian News & Broadcast** | Formal broadcast lower-thirds |
| **Documentary & Cinematic** | Elegant serif for long-form |

Presets configure: max chars/line, max lines, reading speed, font, size, and colors. They apply when generating captions and when exporting **ASS**.

---

## 5. Troubleshooting & Error Messages

See `TROUBLESHOOTING.md` for the full list of common errors with solutions.

Quick list of what you'll see:

| Message | Meaning | Action |
| :--- | :--- | :--- |
| AI Engine **Disconnected** | Engine not running | Run `.\start-yenecut.ps1` |
| Engine **Token not set** | Token is empty | Paste token from `%LOCALAPPDATA%\YeneCut\engine-credentials.json` into Settings |
| "Premiere Pro not running / UXP API unavailable" | Not in Premiere, or old host | Open panel inside **Premiere Pro 25.6+** |
| "Duplicate instance of source media…" | Two instances of the same clip on the same track | Duplicate the clip or edit the other instance |
| "Clip overlaps another clip…" | Unrelated clip in the way | Move or trim the other clip first |
| "Adjustment layer / nested sequence / reversed clip" | Unsupported target | Choose a media clip to edit |
| Transcription failed, engine error | Engine down or error | Check AI Engine status; restart engine |
| "FFmpeg not found" | Non-WAV media unsupported | Install FFmpeg (helper script exists) |

---

## 6. Privacy & Performance Notes

- **Loopback-only local processing:** audio and transcript processing runs locally on `127.0.0.1:8765` with default-deny path authorization. No external cloud calls.
- **Adobe version compatibility:** the panel shows Adobe Premiere Pro version, UXP runtime version, and capability badges ("Adobe Premiere Pro Status" card).
- **Non-destructive preview:** markers don't modify your timeline; timeline edits are grouped in a single `executeTransaction` for one-step `Ctrl+Z` undo (subject to live Premiere host verification).
- **Resource use:** silence detection uses ~200 MB RAM per instance; transcription downloads ~250 MB of models (first run) and uses CPU (int8) or GPU if available.

---

## 7. Next Steps

- After installing, run `.\setup-yenecut.ps1` and `.\start-yenecut.ps1` — see `INSTALLATION.md`.
- For upgrades: re-run `setup-yenecut.ps1` and `start-yenecut.ps1`.
- For development: see `DEVELOPMENT.md` and the Level 1–3 test strategy in `docs/testing/TESTING.md`.
- See `PREMIERE_COMPATIBILITY.md` for the full version matrix and evidence.
- Read `Help & Workflows` inside the panel for on-demand workflow guidance.
