"""Tests for strict mentor explicit-command rule, config URL normalization, and CORS safety."""

from __future__ import annotations

from app.core.config import Settings, normalize_sqlalchemy_postgres_url
from app.services.mentor_service import is_explicit_roadmap_update_command


def test_mentor_explicit_command_guard():
    # Casual conversation must NEVER overwrite the roadmap
    assert is_explicit_roadmap_update_command("I already know Python basics") is False
    assert is_explicit_roadmap_update_command("Should I focus more on SQL?") is False
    assert is_explicit_roadmap_update_command("What projects fit Data Analyst?") is False

    # Explicit commands trigger update
    assert is_explicit_roadmap_update_command("Please update my roadmap to focus on SQL") is True
    assert is_explicit_roadmap_update_command("Apply this plan to my roadmap") is True
    assert is_explicit_roadmap_update_command("Yes, update the roadmap") is True


def test_postgres_url_normalization():
    assert normalize_sqlalchemy_postgres_url("postgres://u:p@h:5432/db").startswith(
        "postgresql+psycopg://"
    )
    assert normalize_sqlalchemy_postgres_url("postgresql://u:p@h:5432/db").startswith(
        "postgresql+psycopg://"
    )
    already = "postgresql+psycopg://u:p@h:5432/db?sslmode=require"
    assert normalize_sqlalchemy_postgres_url(already) == already


def test_cors_origins_strips_wildcard():
    s = Settings(allowed_origins="*, https://pathfinder.vercel.app/, http://localhost:3000")
    assert "*" not in s.cors_origins
    assert "https://pathfinder.vercel.app" in s.cors_origins
    assert "http://localhost:3000" in s.cors_origins
