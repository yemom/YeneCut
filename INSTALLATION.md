# YeneCut AI — Windows Installation Guide

Beginner-friendly setup for video editors on Windows 11. **No coding experience needed.**

> **Two ways to use YeneCut AI:**
> - **Normal user?** Install the packaged `.ccx` → see [Section 4 — Normal User Installation](#4-normal-user-installation).
> - **Want the full development workflow?** Run the scripts → see [Section 5 — Developer Installation](#5-developer-installation).

---

## 1. Prerequisites

Run this checker to verify your machine is ready:

```powershell
.\scripts\windows\check-prerequisites.ps1
```

It prints `[PASS]`, `[WARN]`, or `[FAIL]` per item:

| Requirement | Recommended | Notes |
| :--- | :--- | :--- |
| OS | Windows 11 64-bit (or Windows 10 21H2+) | |
| Node.js | v20.19+ or v22.12+ (v22 LTS recommended for Vite 8) | Installed via npm for the plugin build |
| npm | v10+ | Comes with Node.js |
| Python | 3.10+ (3.13 recommended) | For the local AI engine |
| FFmpeg | v6+ on PATH | Needed for non-WAV media (mp4, mov, etc.) — install via the helper: `.\scripts\windows\setup-ffmpeg.ps1` |
| Adobe Premiere Pro | 25.6+ | The plugin requires 25.6+ (manifest `minVersion`) |
| UXP Developer Tool (UDT) | 2.2+ (dev only) | Only needed if developing/testing plugins yourself |

You do **not** need to install the AI engine separately — it's built into the YeneCut AI package (see [Section 3 — AI Engine Setup](#3-ai-engine-setup)).

---

## 2. First-Time Setup (Developer Machine)

Open PowerShell as your user, then run the one-command setup:

```powershell
.\setup-yenecut.ps1
```

What it does (idempotent — safe to run twice):

1. Checks prerequisites (`check-prerequisites.ps1`).
2. Creates the Python venv at `apps\ai-engine\.venv` if missing.
3. Installs Python dependencies (`apps\ai-engine\requirements.txt`).
4. Installs Node.js dependencies (`npm install`).
5. Validates configuration; creates `%LOCALAPPDATA%\YeneCut` directories if missing.
6. Generates a cryptographically-secure pairing token at `%LOCALAPPDATA%\YeneCut\engine-credentials.json` **when required** (if you already have one, it is kept).
7. Builds the plugin to `apps\premiere-plugin\dist\` and validates the UXP manifest.
8. Prints a summary: `[8/8] Setup summary — Warnings: N | Failures: M`.

> 💡 **Note on step 6:** The token is a local-only secret that pairs the AI engine with the plugin panel. It is stored in `%LOCALAPPDATA%\YeneCut\engine-credentials.json`. It is **never** a cloud credential and is not required by normal users to paste anything (the engine reads this file automatically).

Typical output:

```
[1/8] Prerequisites check
    [PASS] OS: Microsoft Windows 11 Pro
    [PASS] Node.js: v22.15.1
    ...
[8/8] Setup summary
      Warnings: 0 | Failures: 0
Setup complete! Next steps:
  1. Run .\start-yenecut.ps1 to start the AI engine.
  2. Open Adobe Premiere Pro (25.6+), then Window > UXP Plugins > YeneCut AI.
  3. Paste the engine token from: C:\Users\<you>\AppData\Local\YeneCut\engine-credentials.json
```

---

## 3. AI Engine Setup (Built Into the Package)

The AI engine is the local FastAPI service that powers silence detection and transcription. **Normal users do not need to install it separately** — the packaged app includes the engine code, and `start-yenecut.ps1` launches it.

> ⚠️ **Important:** the AI engine requires the `faster-whisper` package (downloaded automatically via `pip install -r requirements.txt` during setup) and needs internet access **once** to download the initial speech models (`small` by default, ~250 MB). On later runs, models are cached.

---

## 4. Normal User Installation (`.ccx` Package)

### 4.1 Find the package

After setup, the package is built at:

```
apps\premiere-plugin\dist
```

It is also packaged into a single-file installer (requires Inno Setup v6 — see `installer\inno-setup\yenecut.iss` and `scripts\windows\package-distribution.ps1`):

```
YeneCut-AI.ccx                    (single-file UXP plugin)
YeneCut-AI-Windows-Package.zip    (full distribution zip)
```

> If you were given a `.ccx` file from someone else, it contains everything needed — no development tools required.

### 4.2 Install into Adobe Premiere

1. Make sure Adobe Premiere Pro is **closed**.
2. Double-click the `.ccx` file — Adobe's Creative Cloud installer opens and asks where to install. Install to the default location (or user directory).
3. If you use the Inno Setup package instead, run `YeneCut-AI-Setup-v0.1.0.exe` and follow the wizard.

### 4.3 Open the panel in Premiere

1. Start Adobe Premiere Pro (25.6 or newer).
2. Go to: **Window → UXP Plugins → YeneCut AI** (or **Window → UXP Plugins (Beta) → YeneCut AI**).
   - If you don't see the panel: ensure the plugin is loaded in UDT (Developer Mode) or installed via Creative Cloud Desktop.
3. You should see the **YeneCut AI** panel open. It shows a Dashboard with Project/Sequence/Frame rate and an AI Engine status.

> The panel does **not** connect to the AI engine by itself until the engine is running — see 4.4.

### 4.4 Start the AI engine

1. In PowerShell, run:

   ```powershell
   .\start-yenecut.ps1
   ```

2. Wait until the health check passes:

   ```
   [5/6] Waiting for health endpoint (up to 60s)...
         PASS: Health check OK - engine version 0.1.0, ffmpeg available: False
   ```

3. In Premiere: the panel's **AI Engine** status shows `Connected` and the panel refreshes.

### 4.5 Check plugin status

The plugin panel itself shows:

- **Project / Sequence / Frame rate** — detected context
- **AI Engine** — `Connected (version X, FFmpeg yes/no)` or `Disconnected — Start the AI engine (see Settings tab)`
- **Adobe Version / Plugin Version** — compatibility status card
- **Target Clip** — the clip YeneCut will edit

If AI Engine shows **Disconnected**: run `.\start-yenecut.ps1` again and open the **Settings** tab in the panel — it shows whether the token is set and lets you paste it.

### 4.6 Uninstall

```powershell
.\installer\uninstall.ps1
# or, for a full removal including user data:
.\installer\uninstall.ps1 -RemoveData
```

### 4.7 Update

- For the packaged `.ccx`: uninstall, then install the newer package.
- For developer builds: re-run `.\setup-yenecut.ps1` and load the fresh `dist\manifest.json` in UDT (see [Section 5](#5-developer-installation)).

---

## 5. Developer & Testing Installation (Recommended: UDT Loading)

> 💡 **Recommended Next Step:** Always use **Adobe UXP Developer Tool (UDT)** first while developing, testing, and debugging YeneCut AI. UDT provides live console debugging, reload-on-save, and error tracing. Once the plugin passes all real-host validation tests (`docs/testing/PREMIERE_PRO_VALIDATION_PLAN.md`), the packaged `.ccx` distribution can be validated separately via Creative Cloud Desktop or UPIA.

### 5.1 Install Adobe Premiere Pro + UDT

1. Install Adobe Premiere Pro 25.6+ (required — YeneCut loads only in Premiere).
2. Install the **Adobe UXP Developer Tool (UDT)** from Creative Cloud Desktop (under Apps → Utilities / Developer Tools).

### 5.2 Build the Plugin First

Before loading in UDT, ensure the plugin has been built so the `dist/` directory exists:

```powershell
npm run build
# or: .\setup-yenecut.ps1
```

This compiles TypeScript/React via Vite and generates `apps\premiere-plugin\dist\manifest.json`.

### 5.3 Add the Built Plugin in UDT

> ⚠️ **Important:** Do NOT select the project root or the `public\` folder. UDT requires the **built** manifest located in `apps\premiere-plugin\dist\manifest.json`.

1. Open **Adobe UXP Developer Tool (UDT)**.
2. Enable **Developer Mode** in Premiere Pro if prompted.
3. Click **Add Plugin...** in UDT.
4. Browse to and select:
   ```
   apps\premiere-plugin\dist\manifest.json
   ```
5. Click **Load** (or **Watch** to auto-sync changes during development).
6. In Premiere Pro, open the panel: **Window → UXP Plugins → YeneCut AI** (or **Window → UXP Plugins (Beta) → YeneCut AI**).

### 5.4 Use Load & Watch during development

In UDT, after adding the built plugin:

- Click **Load** to load the plugin into the running Premiere instance.
- Click **Watch** (or Load & Watch) to automatically push changes when you rebuild.
- Open the **Debugger** console in UDT to view `[YeneCut]` logs, network calls, and exceptions.
- The panel also has a **Reload** action in UDT and in Premiere.

### 5.5 Daily workflow for developers

```powershell
.\setup-yenecut.ps1        # install/upgrade dependencies (idempotent)
.\start-yenecut.ps1        # start the AI engine (idempotent — reuse if already up)
npm run build             # rebuild plugin after UI/service edits
.\stop-yenecut.ps1         # stop only the YeneCut-started engine process
```

### 5.6 Debugging errors

See `TROUBLESHOOTING.md` (common errors + solutions) and the **Help & Workflows** tab inside the panel.

---

## 6. Daily Startup (Summary)

```powershell
.\start-yenecut.ps1        # 1) starts AI engine, waits for health, prints plugin path
```

Then in **Premiere Pro** (open a project + sequence): **Window → UXP Plugins → YeneCut AI**.

Stop when done:

```powershell
.\stop-yenecut.ps1
```

> 💡 **First-run tip for users:** The AI engine may take 5–15 seconds to start (first run downloads/loads speech models). The panel shows "Disconnected" until the health check passes — that's normal on cold start.

---

## 7. Automated Verification Commands (Developer)

Run the full verification suite after setup:

```powershell
.\scripts\windows\run-tests.ps1    # Python (pytest) + Premiere plugin (vitest)
.\scripts\windows\check-prerequisites.ps1  # full prerequisite health check
```

Other useful commands:

```powershell
npm run build --prefix apps\premiere-plugin   # rebuild plugin (vite + validation)
npm run typecheck --prefix apps\premiere-plugin  # TypeScript typecheck
```
