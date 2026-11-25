from __future__ import annotations

import hmac
import logging
import os
import stat
import tempfile
import threading
from pathlib import Path

from fastapi import HTTPException, Security
from fastapi.security import APIKeyHeader

from app.config import engine_token
from app.core.exceptions import SecurityError

logger = logging.getLogger(__name__)

api_key_header = APIKeyHeader(name="X-YeneCut-Token", auto_error=False)


def verify_token(token: str | None = Security(api_key_header)) -> str:
    expected = engine_token()
    if token is None or not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing engine token")
    return token


ALLOWED_MEDIA_EXTENSIONS = {
    ".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg",
    ".mp4", ".mov", ".mkv", ".avi", ".mxf",
}
ALLOWED_FONT_EXTENSIONS = {".ttf", ".otf", ".woff", ".woff2", ".ttc"}
ALLOWED_OUTPUT_EXTENSIONS = {".wav", ".srt", ".vtt", ".ass", ".json", ".txt"}

WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}

_AUTH_LOCK = threading.RLock()
_authorized_media_roots: set[Path] = set()
_authorized_media_files: set[Path] = set()
_authorized_output_roots: set[Path] = set()
_authorized_font_roots: set[Path] = set()
_authorized_font_files: set[Path] = set()


def _parse_env_roots(*env_names: str) -> list[Path]:
    roots: list[Path] = []
    for name in env_names:
        raw = os.environ.get(name, "").strip()
        if not raw:
            continue
        for entry in raw.split(os.pathsep):
            entry = entry.strip()
            if not entry:
                continue
            try:
                p = Path(entry).expanduser()
                _reject_symlink_or_junction(p, name)
                roots.append(p.resolve())
            except SecurityError:
                logger.warning("Ignoring unsafe root in %s", name)
    return roots


def _default_system_font_roots() -> list[Path]:
    roots: list[Path] = []
    windir = os.environ.get("WINDIR")
    if windir:
        roots.append(Path(windir) / "Fonts")
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        roots.append(Path(local_app_data) / "Microsoft" / "Windows" / "Fonts")
    resolved: list[Path] = []
    for r in roots:
        if r.exists() and r.is_dir() and not r.is_symlink():
            resolved.append(r.resolve())
    return resolved


def _is_under_any_root(candidate: Path, roots: list[Path] | set[Path]) -> bool:
    for root in roots:
        try:
            if candidate == root or candidate.is_relative_to(root):
                return True
        except ValueError:
            continue
    return False


def _get_approved_media_roots() -> list[Path]:
    with _AUTH_LOCK:
        return [*_parse_env_roots("YENECUT_MEDIA_ROOT", "YENECUT_MEDIA_ROOTS"), *_authorized_media_roots]


def _get_approved_output_roots() -> list[Path]:
    with _AUTH_LOCK:
        return [*_parse_env_roots("YENECUT_OUTPUT_ROOT", "YENECUT_OUTPUT_ROOTS"), *_authorized_output_roots]


def _get_approved_font_roots() -> list[Path]:
    with _AUTH_LOCK:
        return [
            *_parse_env_roots("YENECUT_FONT_ROOT", "YENECUT_FONT_ROOTS"),
            *_authorized_font_roots,
            *_default_system_font_roots(),
        ]


def authorize_media_root(root_path: str | Path) -> Path:
    """Explicitly authorize a directory as an approved media root."""
    raw = Path(root_path).expanduser()
    if not raw.is_absolute():
        raise SecurityError("media root must be absolute")
    _reject_symlink_or_junction(raw, "media_root")
    resolved = raw.resolve()
    if not resolved.exists() or not resolved.is_dir():
        raise SecurityError(f"media root does not exist or is not a directory: {resolved}")
    with _AUTH_LOCK:
        _authorized_media_roots.add(resolved)
    return resolved


def authorize_media_path(source_path: str | Path) -> Path:
    """Explicitly authorize a user-selected media file (e.g. from Premiere selection)."""
    if not source_path:
        raise SecurityError("source_path is required")
    raw = Path(source_path).expanduser()
    if not raw.is_absolute():
        raise SecurityError("source_path must be absolute")
    _reject_symlink_or_junction(raw, "source_path")
    resolved = raw.resolve()
    if not resolved.exists() or not resolved.is_file():
        raise SecurityError(f"source file does not exist: {resolved}")
    if resolved.suffix.lower() not in ALLOWED_MEDIA_EXTENSIONS:
        raise SecurityError(f"unsupported media extension: {resolved.suffix}")
    with _AUTH_LOCK:
        _authorized_media_files.add(resolved)
    return resolved


def authorize_output_root(root_path: str | Path) -> Path:
    """Explicitly authorize a directory as an approved export/output destination."""
    if not root_path:
        raise SecurityError("output_root is required")
    raw = Path(root_path).expanduser()
    if not raw.is_absolute():
        raise SecurityError("output_root must be absolute")
    _reject_symlink_or_junction(raw, "output_root")
    resolved = raw.resolve()
    if resolved.exists() and not resolved.is_dir():
        raise SecurityError(f"output_root is not a directory: {resolved}")
    resolved.mkdir(parents=True, exist_ok=True)
    _reject_symlink_or_junction(resolved, "output_root")
    with _AUTH_LOCK:
        _authorized_output_roots.add(resolved)
    return resolved


def authorize_font_root(root_path: str | Path) -> Path:
    """Explicitly authorize a directory as an approved font root."""
    raw = Path(root_path).expanduser()
    if not raw.is_absolute():
        raise SecurityError("font_root must be absolute")
    _reject_symlink_or_junction(raw, "font_root")
    resolved = raw.resolve()
    if not resolved.exists() or not resolved.is_dir():
        raise SecurityError(f"font_root does not exist or is not a directory: {resolved}")
    with _AUTH_LOCK:
        _authorized_font_roots.add(resolved)
    return resolved


def authorize_font_path(font_path: str | Path) -> Path:
    """Explicitly authorize a specific font file."""
    raw = Path(font_path).expanduser()
    if not raw.is_absolute():
        raise SecurityError("font_path must be absolute")
    _reject_symlink_or_junction(raw, "font_path")
    resolved = raw.resolve()
    if not resolved.exists() or not resolved.is_file():
        raise SecurityError(f"font file does not exist: {resolved}")
    if resolved.suffix.lower() not in ALLOWED_FONT_EXTENSIONS:
        raise SecurityError(f"unsupported font extension: {resolved.suffix}")
    with _AUTH_LOCK:
        _authorized_font_files.add(resolved)
    return resolved


def clear_path_authorizations() -> None:
    """Clear all runtime-authorized media, output, and font paths/roots."""
    with _AUTH_LOCK:
        _authorized_media_roots.clear()
        _authorized_media_files.clear()
        _authorized_output_roots.clear()
        _authorized_font_roots.clear()
        _authorized_font_files.clear()


def _is_junction(path: Path) -> bool:
    isj = getattr(os.path, "isjunction", None)
    if callable(isj):
        try:
            return bool(isj(str(path)))
        except OSError:
            return False
    return False


def _reject_symlink_or_junction(raw_path: Path, label: str) -> None:
    path_str = str(raw_path)
    normalized = path_str.replace("/", "\\")

    # Reject device namespaces and extended prefixes (\\.\, \\?\, \\?\UNC\)
    if normalized.startswith("\\\\.\\") or normalized.startswith("\\\\?\\"):
        raise SecurityError(f"{label}: device and extended paths are not allowed: {raw_path}")

    # Reject remote UNC network paths to prevent Windows SMB credential leaks / NTLM relay
    if normalized.startswith("\\\\"):
        raise SecurityError(f"{label}: UNC network paths are not allowed: {raw_path}")

    # Reject NTFS Alternate Data Streams (colon outside drive anchor) and Windows reserved names
    anchor = raw_path.anchor
    for part in raw_path.parts:
        if part == anchor:
            continue
        if ":" in part:
            raise SecurityError(f"{label}: NTFS alternate data streams are not allowed: {raw_path}")
        clean_part = part.rstrip(" .")
        base_name = clean_part.split(".")[0].rstrip(" ").upper()
        if base_name in WINDOWS_RESERVED_NAMES:
            raise SecurityError(f"{label}: path contains Windows reserved device name '{part}': {raw_path}")

    # Walk every existing component to catch symlinks and Windows junctions along the path
    current = raw_path
    while True:
        if current.is_symlink() or _is_junction(current):
            raise SecurityError(f"{label}: symlink or junction is not allowed: {raw_path}")
        parent = current.parent
        if parent == current:
            break
        current = parent

    lexical = os.path.normcase(os.path.abspath(str(raw_path)))
    try:
        real = os.path.normcase(os.path.realpath(str(raw_path)))
    except OSError as exc:
        raise SecurityError(f"{label}: unable to resolve path: {exc}") from exc
    if lexical != real:
        raise SecurityError(f"{label}: symlink or junction is not allowed: {raw_path}")


def _assert_no_symlink_escape(path: Path, label: str) -> None:
    _reject_symlink_or_junction(path, label)


def _validate_font_signature_bytes(header: bytes, suffix: str, path: Path) -> None:
    if suffix == ".ttf" and not header.startswith(b"\x00\x01\x00\x00"):
        raise SecurityError(f"invalid TrueType font signature: {path}")
    if suffix == ".otf" and not header.startswith(b"OTTO"):
        raise SecurityError(f"invalid OpenType font signature: {path}")
    if suffix == ".woff" and not header.startswith(b"wOFF"):
        raise SecurityError(f"invalid WOFF font signature: {path}")
    if suffix == ".woff2" and not header.startswith(b"wOF2"):
        raise SecurityError(f"invalid WOFF2 font signature: {path}")
    if suffix == ".ttc" and not header.startswith(b"ttcf"):
        raise SecurityError(f"invalid TrueType collection signature: {path}")


def validate_font_path(font_path: str, max_bytes: int = 50 * 1024 * 1024) -> Path:
    if not font_path:
        raise SecurityError("font_path is required")
    raw_path = Path(font_path).expanduser()
    if not raw_path.is_absolute():
        raise SecurityError("font_path must be absolute")
    _reject_symlink_or_junction(raw_path, "font_path")
    path = raw_path.resolve()

    with _AUTH_LOCK:
        is_authorized = path in _authorized_font_files or _is_under_any_root(path, _get_approved_font_roots())
    if not is_authorized:
        raise SecurityError(f"font_path is not in an approved font location: {path}")

    if path.suffix.lower() not in ALLOWED_FONT_EXTENSIONS:
        raise SecurityError(f"unsupported font extension: {path.suffix}")

    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    try:
        fd = os.open(str(path), flags)
    except OSError as exc:
        raise SecurityError(f"font file does not exist or cannot be opened: {path}") from exc
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise SecurityError(f"font_path is not a regular file: {path}")
        if st.st_size <= 0 or st.st_size > max_bytes:
            raise SecurityError(f"font file size is outside allowed range: {st.st_size}")
        header = os.read(fd, 12)
    finally:
        os.close(fd)

    _validate_font_signature_bytes(header, path.suffix.lower(), path)
    return path


def _validate_media_signature_bytes(header: bytes, suffix: str, path: Path) -> None:
    if suffix == ".wav" and not (header.startswith(b"RIFF") and header[8:12] == b"WAVE"):
        raise SecurityError(f"invalid WAV file signature: {path}")
    if suffix == ".mp3" and not (header.startswith(b"ID3") or header[:2] == b"\xff\xfb"):
        raise SecurityError(f"invalid MP3 file signature: {path}")
    if suffix == ".flac" and not header.startswith(b"fLaC"):
        raise SecurityError(f"invalid FLAC file signature: {path}")
    if suffix == ".ogg" and not header.startswith(b"OggS"):
        raise SecurityError(f"invalid OGG file signature: {path}")
    if suffix in {".mp4", ".mov", ".m4a"} and header[4:8] != b"ftyp":
        raise SecurityError(f"invalid MP4/MOV file signature: {path}")
    if suffix == ".mkv" and header[:4] != b"\x1aE\xdf\xa3":
        raise SecurityError(f"invalid Matroska file signature: {path}")
    if suffix == ".avi" and not (header.startswith(b"RIFF") and header[8:12] == b"AVI "):
        raise SecurityError(f"invalid AVI file signature: {path}")
    if suffix == ".mxf" and header[:4] != b"\x06\x0e\x2b\x34":
        raise SecurityError(f"invalid MXF file signature: {path}")


def validate_source_path(source_path: str, max_bytes: int) -> Path:
    if not source_path:
        raise SecurityError("source_path is required")
    raw_path = Path(source_path).expanduser()
    if not raw_path.is_absolute():
        raise SecurityError("source_path must be absolute")
    _reject_symlink_or_junction(raw_path, "source_path")
    path = raw_path.resolve()

    if path.suffix.lower() not in ALLOWED_MEDIA_EXTENSIONS:
        raise SecurityError(f"unsupported media extension: {path.suffix}")

    with _AUTH_LOCK:
        is_authorized = path in _authorized_media_files or _is_under_any_root(path, _get_approved_media_roots())
    if not is_authorized:
        raise SecurityError(f"source_path is not in an approved media location or explicitly authorized: {path}")

    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    try:
        fd = os.open(str(path), flags)
    except OSError as exc:
        raise SecurityError(f"source file does not exist or cannot be opened: {path}") from exc
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise SecurityError(f"source_path is not a regular file: {path}")
        if st.st_size <= 0 or st.st_size > max_bytes:
            raise SecurityError(f"source file size is outside allowed range: {st.st_size}")
        header = os.read(fd, 32)
    finally:
        os.close(fd)

    _validate_media_signature_bytes(header, path.suffix.lower(), path)
    return path


def validate_output_path(output_path: str, *, allow_overwrite: bool = True) -> Path:
    if not output_path:
        raise SecurityError("output_path is required")
    raw_path = Path(output_path).expanduser()
    if not raw_path.is_absolute():
        raise SecurityError("output_path must be absolute")
    _reject_symlink_or_junction(raw_path, "output_path")
    path = raw_path.resolve()

    if path.suffix.lower() not in ALLOWED_OUTPUT_EXTENSIONS:
        raise SecurityError(f"unsupported output extension: {path.suffix}")

    approved_roots = _get_approved_output_roots()
    if not approved_roots or not _is_under_any_root(path, approved_roots):
        raise SecurityError(f"output_path is not within an approved output directory: {path}")

    if path.is_symlink() or _is_junction(path):
        raise SecurityError(f"output_path: symlink or junction is not allowed: {path}")
    if path.exists():
        if path.is_dir():
            raise SecurityError(f"output_path points to a directory: {path}")
        if not allow_overwrite:
            raise SecurityError(f"output_path already exists and overwrite is disabled: {path}")

    path.parent.mkdir(parents=True, exist_ok=True)
    _reject_symlink_or_junction(path.parent, "output_path parent")
    return path


def write_validated_output(
    output_path: str,
    content: str,
    *,
    allow_overwrite: bool = True,
    encoding: str = "utf-8",
) -> Path:
    """Validate output_path against approved output roots and write without symlink-swap races."""
    path = validate_output_path(output_path, allow_overwrite=allow_overwrite)
    data = content.encode(encoding)

    if not allow_overwrite:
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
        try:
            fd = os.open(str(path), flags, 0o600)
        except FileExistsError as exc:
            raise SecurityError(f"output_path already exists and overwrite is disabled: {path}") from exc
        try:
            os.write(fd, data)
        finally:
            os.close(fd)
        return path

    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=str(path.parent),
            prefix=".yenecut_tmp_",
            suffix=path.suffix,
            delete=False,
        ) as tmp:
            tmp_path = tmp.name
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
        if path.is_symlink() or _is_junction(path):
            raise SecurityError(f"output_path became a symlink or junction during write: {path}")
        os.replace(tmp_path, str(path))
        tmp_path = None
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return path


def sanitize_filename(name: str) -> str:
    return "".join(ch for ch in name if ch.isalnum() or ch in "._-").strip("._-") or "output"
