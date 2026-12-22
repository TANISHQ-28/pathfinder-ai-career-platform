"""Application settings loaded from environment variables."""

from __future__ import annotations

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_sqlalchemy_postgres_url(raw_url: str) -> str:
    """Ensure SQLAlchemy 2.0 uses psycopg3 driver for PostgreSQL URLs."""
    url = (raw_url or "").strip()
    if not url:
        return url
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


class Settings(BaseSettings):
    """Typed environment configuration for Pathfinder AI FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    database_url: str = ""
    direct_url: str = ""
    # Supabase Auth (server-side JWT verification).
    # Keep SUPABASE_SECRET_KEY strictly backend-only; leave empty unless admin Auth ops are needed.
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""
    supabase_jwt_audience: str = "authenticated"
    supabase_jwks_ttl_seconds: int = 600
    allow_legacy_session_auth: bool = True
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    allowed_origins: str = "http://localhost:3000,http://localhost:5173"
    firebase_project_id: str = ""
    firebase_service_account_json: str = ""
    firebase_credentials_path: str = ""
    port: int = 8000
    environment: str = "development"
    log_level: str = "INFO"

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_sqlalchemy_postgres_url(self.database_url)

    @property
    def sqlalchemy_migration_url(self) -> str:
        target = self.direct_url.strip() or self.database_url.strip()
        return normalize_sqlalchemy_postgres_url(target)

    @property
    def supabase_issuer(self) -> str:
        base = self.supabase_url.strip().rstrip("/")
        return f"{base}/auth/v1" if base else ""

    @property
    def supabase_jwks_url(self) -> str:
        issuer = self.supabase_issuer
        return f"{issuer}/.well-known/jwks.json" if issuer else ""

    @property
    def cors_origins(self) -> List[str]:
        origins = [
            origin.strip().rstrip("/")
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]
        # Never allow wildcard '*' alongside credentials on authenticated APIs
        return [origin for origin in origins if origin != "*"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
