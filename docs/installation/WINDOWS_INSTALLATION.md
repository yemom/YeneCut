# YeneCut AI — Windows Installation & Deployment Guide

> This is the **canonical developer installation doc** for Windows. For users installing the packaged product, see [INSTALLATION.md](../../INSTALLATION.md).

---

## 1. System Requirements

- **OS:** Windows 11 (64-bit) or Windows 10 (64-bit version 21H2+).
- **Adobe Premiere Pro:** 25.6+ (required — the manifest `minVersion`).
- **Node.js:** v20.19+ or v22.12+ (v22 LTS recommended for Vite 8).
- **Python:** 3.10+ (3.11 / 3.13 recommended).
- **FFmpeg:** Installed and available on PATH (for non-WAV media). Helper: `scripts\windows\setup-ffmpeg.ps1`.

Run the full check: `.\scripts\windows\check-prerequisites.ps1`.

---

## 2. Canonical Workflow (Root Scripts — idempotent)

| Script | Purpose |
| :--- | :--- |
| `setup-yenecut.ps1` | One-command setup: prerequisites, venv, pip install, npm install, config validation, pairing token generation, plugin build, summary report |
| `start-yenecut.ps1` | One-command start: health check, start AI engine, wait for `/health`, display plugin build location, print instructions |
| `stop-yenecut.ps1` | Safely stops ONLY the engine process started by `start-yenecut.ps1` (tracked by PID file) |
| `scripts\windows\check-prerequisites.ps1` | Comprehensive prerequisites check (Windows/PowerShell/Node/npm/Python/FFmpeg/venv/port/build/Premiere/UDT) |
| `scripts\windows\setup-python.ps1` | Venv + pip install (legacy helper) |
| `scripts\windows\setup-ai-engine.ps1` | Generate pairing credentials file + directories (legacy helper) |
| `scripts\windows\start-ai-engine.ps1` | Foreground start of the engine (Ctrl+C to stop) |
| `scripts\windows\build-plugin.ps1` | `npm run build` for the plugin (vite + validation) |
| `scripts\windows\package-distribution.ps1` | Build `YeneCut-AI.ccx` + distribution zip |
| `scripts\windows\run-tests.ps1` | Full test suite (Python pytest + plugin vitest) |
| `scripts\windows\validate-plugin.ps1` | Validate the built plugin |
| `installer\install.ps1` / `installer\install-core.ps1` | Production deployment to Adobe UXP directories + shortcuts |
| `installer\uninstall.ps1` | Uninstall extension, shortcuts, optionally user data |

### Step 1 — Setup

```powershell
.\setup-yenecut.ps1
```

Prints `[8/8] Setup summary — Warnings: N | Failures: M`. Zero failures required for a clean install.

### Step 2 — Start the AI engine

```powershell
.\start-yenecut.ps1
```

Waits for the health endpoint and confirms: `PASS: Health check OK - engine version X, ffmpeg available: ...`.

### Step 3 — Open the plugin in Adobe Premiere Pro

1. Open Adobe Premiere Pro (25.6+).
2. **Window → Extensions → YeneCut AI**.

### Step 4 — Daily lifecycle

```powershell
.\start-yenecut.ps1    # start engine (idempotent)
.\stop-yenecut.ps1     # stop only the engine started by YeneCut
```

---

## 3. Production (.ccx) Packaging

```powershell
.\scripts\windows\package-distribution.ps1
```

Produces `YeneCut-AI.ccx` (user package) and `YeneCut-AI-Windows-Package.zip`.

To deploy manually:

```powershell
.\installer\install.ps1
```

---

## 4. Uninstallation

```powershell
.\installer\uninstall.ps1
# or with full user-data removal:
.\installer\uninstall.ps1 -RemoveData
```

---

## 5. Version Notes

- Adobe Premiere Pro UXP is supported since **25.6** (Adobe docs). The plugin manifest sets `minVersion: 25.6.0`.
- The Timeline API (`SequenceEditor.createOverwriteItemAction`, `createRemoveItemsAction`) is available since **25.6** per Adobe docs.
- `SequenceSettings.getVideoFrameRate()` is since **26.2** (see `PREMIERE_COMPATIBILITY.md`); on 25.6–26.1.x the engine falls back to `Sequence.getTimebase()`.
