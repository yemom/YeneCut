from __future__ import annotations

import os

os.environ.setdefault("YENECUT_ENGINE_TOKEN", "test-token")

import pytest
from fastapi.testclient import TestClient

from app.core.host_validation import hostname_from_header
from app.main import app

client = TestClient(app)


@pytest.mark.parametrize(
    "header,expected",
    [
        ("127.0.0.1:8765", "127.0.0.1"),
        ("localhost:5174", "localhost"),
        ("[::1]:8765", "::1"),
        ("[::1]", "::1"),
        ("::1", "::1"),
        ("testserver", "testserver"),
        ("127.0.0.1:abc", ""),
        ("user@127.0.0.1", ""),
        ("[::1", ""),
        ("", ""),
    ],
)
def test_hostname_from_header(header, expected):
    assert hostname_from_header(header) == expected


def test_loopback_ipv4_host_accepted():
    assert client.get("/health", headers={"host": "127.0.0.1:8765"}).status_code == 200


def test_loopback_ipv6_host_accepted():
    assert client.get("/health", headers={"host": "[::1]:8765"}).status_code == 200


def test_localhost_host_accepted():
    assert client.get("/health", headers={"host": "localhost:8765"}).status_code == 200


def test_loopback_host_with_unexpected_port_is_still_loopback():
    # Ports vary (engine 8765/8799, Vite 5174); the security boundary is the host.
    assert client.get("/health", headers={"host": "127.0.0.1:9999"}).status_code == 200


@pytest.mark.parametrize("host", ["evil.example", "127.0.0.1.evil.example", "attacker.test:8765"])
def test_non_loopback_host_rejected(host):
    response = client.get("/health", headers={"host": host})
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid Host header"


@pytest.mark.parametrize("host", ["", "127.0.0.1:abc", "user@127.0.0.1", "[::1"])
def test_malformed_host_rejected(host):
    assert client.get("/health", headers={"host": host}).status_code == 400


def test_cross_origin_state_changing_request_rejected():
    response = client.post(
        "/api/v1/security/authorize-media",
        headers={"origin": "https://evil.example"},
        json={"path": "C:\\media\\clip.wav"},
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Origin not allowed"


def test_null_origin_rejected_for_writes():
    response = client.post(
        "/api/v1/security/authorize-media",
        headers={"origin": "null"},
        json={"path": "C:\\media\\clip.wav"},
    )
    assert response.status_code == 403


def test_loopback_origin_reaches_authentication():
    # Allowed origin -> request proceeds to token auth (401 with no token),
    # proving it was not blocked by the origin guard.
    response = client.post(
        "/api/v1/security/authorize-media",
        headers={"origin": "http://127.0.0.1:5174"},
        json={"path": "C:\\media\\clip.wav"},
    )
    assert response.status_code == 401


def test_missing_origin_allowed_for_non_browser_clients():
    response = client.post(
        "/api/v1/security/authorize-media",
        json={"path": "C:\\media\\clip.wav"},
    )
    assert response.status_code == 401


def test_safe_get_not_blocked_by_origin():
    assert client.get("/health", headers={"origin": "https://evil.example"}).status_code == 200
