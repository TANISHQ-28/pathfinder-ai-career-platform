"""SQLAlchemy 2.0 declarative base."""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Shared SQLAlchemy 2.0 declarative base for all 15 Pathfinder AI tables."""
