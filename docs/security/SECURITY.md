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
  - `extract_audio()` additionally holds an open descriptor on the validated source and compares `(st_dev, st_ino, st_size, st_mtime_ns)` before and after processing. If the path is replaced or modified mid-processing, the output is deleted and a `SecurityError` is raised. This detects (but cannot fully prevent) replacement races inherent to FFmpeg's path-based interface.

## Host-Header and Origin Validation

`app/core/host_validation.py` adds defense in depth against DNS rebinding and cross-origin browser requests:

- Only loopback hostnames are accepted (`127.0.0.1`, `localhost`, `::1`, and Starlette's `testserver` for test clients). Ports vary by design (engine `8765`/`8799`, Vite `5174`).
- Malformed Host values (empty, whitespace, userinfo, non-numeric port, unbalanced IPv6 brackets) are rejected with HTTP 400.
- State-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) with an `Origin` header must come from an `http(s)` loopback origin; `Origin: null` and external origins are rejected with HTTP 403.
- Requests without `Origin` (UXP host, CLI clients) remain allowed; authentication is still required.
- No wildcard CORS is configured, and forwarded headers are not trusted.
