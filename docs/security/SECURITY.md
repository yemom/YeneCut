# YENECUT AI — SECURITY & DATA PRIVACY SPECIFICATION

## 1. Security Architecture & Threat Model

YeneCut AI runs locally on the workstation with zero external telemetry and loopback-only binding.

```
+--------------------------------------------------------+
| Workstation Host                                       |
|                                                        |
|   Premiere Pro (UXP) <====== Loopback ======> FastAPI  |
|                         127.0.0.1:8765                 |
|                     (X-YeneCut-Token)                  |
|                                                        |
|  [NO External Network Calls]  [NO Analytics]           |
+--------------------------------------------------------+
```

---

## 2. Security Controls & Mitigations

### 2.1 Network Exposure
- **Control:** The FastAPI server listens strictly on `127.0.0.1`. Binding to `0.0.0.0` or public interfaces is prohibited.
- **Verification:** Verified via `uvicorn.run(host="127.0.0.1")` in launcher scripts and tests.

### 2.2 Authentication & Secret Lifecycle
- **Control:** Every endpoint (except `/health` and `/api/v1/health`) requires header `X-YeneCut-Token`.
- **Secret Storage:** Stored in `%LOCALAPPDATA%\YeneCut\engine-credentials.json` or overridden via `YENECUT_ENGINE_TOKEN`.
- **Constant-Time Verification:** Handled via `hmac.compare_digest` in `apps/ai-engine/app/core/security.py`.
- **Logging Policy:** Tokens, credentials, and transcript contents are never logged.

### 2.3 Filesystem Access & Path Authorization Policy (Implemented)
YeneCut AI enforces a **default-deny** filesystem authorization model in `apps/ai-engine/app/core/security.py`:

- **Media Input Authorization (Default-Deny):**
  - `validate_source_path()` rejects all media paths unless they reside inside an approved media root (`YENECUT_MEDIA_ROOT` / `YENECUT_MEDIA_ROOTS` or `authorize_media_root()`) **or** the specific user-selected file has been explicitly authorized via `authorize_media_path()` / authenticated `POST /api/v1/security/authorize-media`.
  - When `YENECUT_MEDIA_ROOT` is unset, the engine does **not** fall back to unrestricted filesystem access.
  - The Premiere UXP client authorizes the user's selected timeline clip media path via `POST /api/v1/security/authorize-media` (using `X-YeneCut-Token`) before invoking audio analysis, silence detection, or transcription.
- **Output Destination Authorization (Default-Deny):**
  - `validate_output_path()` and `write_validated_output()` reject relative paths and require an approved output directory (`YENECUT_OUTPUT_ROOT` / `YENECUT_OUTPUT_ROOTS` or `authorize_output_root()` / `POST /api/v1/security/authorize-output`).
  - Overwrite behavior is explicit (`allow_overwrite`); writes use atomic sibling temp-file replacement or `O_CREAT | O_EXCL` to reduce TOCTOU exposure.
- **Windows Path & Link Hardening:**
  - Rejects UNC network paths (`\\server\share`, `//server/share`) to prevent SMB/NTLM credential leaks.
  - Rejects device namespaces (`\\.\...`) and extended paths (`\\?\...`, `\\?\UNC\...`).
  - Rejects Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, including with extensions or trailing spaces/dots).
  - Rejects NTFS Alternate Data Streams (`:` outside the drive anchor).
  - Rejects symlinks and Windows directory junctions along any path component (`is_symlink()`, `os.path.isjunction()`, and `abspath` vs `realpath` comparison).
- **TOCTOU & Magic-Byte Validation:**
  - `validate_source_path()` and `validate_font_path()` open the target file descriptor once, verify `fstat` regular-file and size bounds on the open descriptor, and validate magic-byte signatures from that descriptor.
  - Allowed extensions: media (`.wav`, `.mp3`, `.m4a`, `.aac`, `.flac`, `.ogg`, `.mp4`, `.mov`, `.mkv`, `.avi`, `.mxf`), fonts (`.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc`), and outputs (`.wav`, `.srt`, `.vtt`, `.ass`, `.json`, `.txt`).
