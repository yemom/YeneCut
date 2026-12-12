"""Host-header and Origin validation for the loopback-only engine.

Threat model: a malicious website cannot read the engine's responses without
the pairing token, but it can still make the user's browser send requests to
127.0.0.1. DNS rebinding makes an attacker-controlled hostname resolve to
loopback while the browser sends ``Host: attacker.example``. We therefore
accept only loopback hostnames (plus Starlette's ``testserver`` used by test
clients), and we reject cross-origin state-changing requests.

No wildcard CORS is configured; this middleware adds defense in depth.
"""

from __future__ import annotations

from collections.abc import Iterable
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

DEFAULT_ALLOWED_HOSTS = ("127.0.0.1", "localhost", "::1", "testserver")
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1", "testserver"}
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def hostname_from_header(host_header: str) -> str:
    """Extract a normalized hostname from a Host header value.

    Handles IPv4 (``127.0.0.1:8765``), IPv6 (``[::1]:8765``), bare IPv6, and
    rejects malformed values (empty, whitespace, userinfo, invalid ports).
    """
    value = (host_header or "").strip().lower()
    if not value or any(ch.isspace() for ch in value) or "@" in value:
        return ""
    if value.startswith("["):
        end = value.find("]")
        if end == -1:
            return ""
        rest = value[end + 1 :]
        if rest and not (rest.startswith(":") and rest[1:].isdigit()):
            return ""
        return value[1:end]
    if value.count(":") == 1:
        name, port = value.split(":", 1)
        if not port.isdigit():
            return ""
        return name
    if value.count(":") > 1:  # bare IPv6 without brackets
        return value
    return value


class HostValidationMiddleware(BaseHTTPMiddleware):
    def __init__(
        self,
        app,
        allowed_hosts: Iterable[str] = DEFAULT_ALLOWED_HOSTS,
        allowed_origins: Iterable[str] | None = None,
    ) -> None:
        super().__init__(app)
        self.allowed_hosts = {h.lower() for h in allowed_hosts}
        # None => allow any loopback origin (any port); explicit set => exact.
        self.allowed_origins = None if allowed_origins is None else {o.lower() for o in allowed_origins}

    def _origin_allowed(self, origin: str) -> bool:
        if not origin:
            return True  # non-browser clients (UXP, curl) may omit Origin
        if origin.lower() == "null":
            return False
        if self.allowed_origins is not None:
            return origin.lower() in self.allowed_origins
        try:
            parsed = urlsplit(origin)
            return parsed.scheme in ("http", "https") and (parsed.hostname or "").lower() in _LOOPBACK_HOSTS
        except ValueError:
            return False

    async def dispatch(self, request: Request, call_next):
        hostname = hostname_from_header(request.headers.get("host", ""))
        if hostname not in self.allowed_hosts:
            return JSONResponse(status_code=400, content={"detail": "Invalid Host header"})

        if request.method not in _SAFE_METHODS:
            origin = request.headers.get("origin", "")
            if not self._origin_allowed(origin):
                return JSONResponse(status_code=403, content={"detail": "Origin not allowed"})

        return await call_next(request)


def install_host_validation(
    app: FastAPI,
    allowed_hosts: Iterable[str] = DEFAULT_ALLOWED_HOSTS,
    allowed_origins: Iterable[str] | None = None,
) -> None:
    app.add_middleware(
        HostValidationMiddleware,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
    )
