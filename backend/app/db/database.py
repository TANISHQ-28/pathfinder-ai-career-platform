"""SQLAlchemy 2.0 engine and session factory for Supabase PostgreSQL."""

from __future__ import annotations

from collections.abc import Generator
from typing import Optional

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

_engine: Optional[Engine] = None
_SessionLocal: Optional[sessionmaker[Session]] = None


def get_engine() -> Engine:
    """Create or return the singleton SQLAlchemy engine configured for Supabase PostgreSQL."""
    global _engine, _SessionLocal
    if _engine is None:
        settings = get_settings()
        db_url = settings.sqlalchemy_database_url
        if not db_url:
            raise RuntimeError(
                "DATABASE_URL is not configured. Set it in backend/.env to your Supabase PostgreSQL URL."
            )
        connect_args = {}
        # Supabase requires TLS; keep local test/dev URLs working when sslmode isn't set
        if "supabase.co" in db_url and "sslmode=" not in db_url:
            connect_args["sslmode"] = "require"
        _engine = create_engine(
            db_url,
            pool_pre_ping=True,
            pool_size=5,
            max_overflow=10,
            pool_recycle=300,
            connect_args=connect_args,
        )
        _SessionLocal = sessionmaker(bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the configured SQLAlchemy sessionmaker."""
    if _SessionLocal is None:
        get_engine()
    assert _SessionLocal is not None
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy Session per request."""
    factory = get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()


def ping_database() -> bool:
    """Execute a lightweight SELECT 1 health probe against PostgreSQL."""
    engine = get_engine()
    with engine.connect() as conn:
        result = conn.execute(text("SELECT 1"))
        return result.scalar() == 1
