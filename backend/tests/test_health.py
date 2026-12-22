"""Health check and unauthenticated route protection tests."""

from __future__ import annotations

from unittest.mock import patch


def test_root_returns_service_metadata(client):
    res = client.get("/")
    assert res.status_code == 200
    body = res.json()
    assert body["service"] == "Pathfinder AI API"
    assert body["health"] == "/api/health"


def test_health_reports_connected_when_db_ok(client):
    with patch("app.api.routes.health.ping_database", return_value=True):
        res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["database"] == "connected"


def test_health_reports_503_when_db_down(client):
    with patch("app.api.routes.health.ping_database", side_effect=RuntimeError("db down")):
        res = client.get("/api/health")
    assert res.status_code == 503
    assert res.json()["database"] == "unavailable"


def test_protected_routes_require_auth(client):
    for path in (
        "/api/auth/me",
        "/api/workspace",
        "/api/careers",
        "/api/skills",
        "/api/assessments",
        "/api/interviews",
        "/api/projects",
        "/api/progress",
    ):
        res = client.get(path)
        assert res.status_code == 401, f"Expected 401 for {path}, got {res.status_code}"
        assert "error" in res.json()
