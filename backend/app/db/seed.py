"""Idempotent database seed helper for the built-in career role catalog."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.catalog_data import CAREER_ROLE_CATALOG
from app.models.entities import CareerRole
from app.utils.json_helpers import json_dumps


def ensure_career_catalog_seeded(db: Session) -> None:
    """Insert missing default career roles without overwriting user-created roles or records."""
    existing_slugs = set(db.scalars(select(CareerRole.slug)).all())
    added = False
    for role in CAREER_ROLE_CATALOG:
        if role["slug"] in existing_slugs:
            continue
        db.add(
            CareerRole(
                slug=role["slug"],
                title=role["title"],
                category=role["category"],
                description=role["description"],
                essential_skills_json=json_dumps(role["essentialSkills"]),
                recommended_tech_json=json_dumps(role["recommendedTech"]),
                is_custom=False,
                created_by_user_id=None,
            )
        )
        added = True
    if added:
        db.commit()
