"""Career Discovery Explorer routes (catalog, custom roles, primary target)."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import asc, or_, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.db.seed import ensure_career_catalog_seeded
from app.models.entities import CareerProfile, CareerRole, User, UserSkill
from app.schemas.careers import (
    CareerRoleRecord,
    CustomCareerRoleRequest,
    PrimaryCareerRoleRequest,
)
from app.schemas.common import OkResponse
from app.services.career_service import generate_custom_career_role
from app.services.gemini_client import format_gemini_error
from app.services.progress_service import log_activity
from app.utils.json_helpers import json_dumps, normalize_skill_key, safe_json_loads

router = APIRouter(prefix="/careers", tags=["careers"])


def _map_role(row: CareerRole) -> CareerRoleRecord:
    return CareerRoleRecord(
        id=row.id,
        slug=row.slug,
        title=row.title,
        category=row.category,
        description=row.description,
        essentialSkills=safe_json_loads(row.essential_skills_json, []),
        recommendedTech=safe_json_loads(row.recommended_tech_json, []),
        isCustom=bool(row.is_custom),
        createdByUserId=row.created_by_user_id,
    )


@router.get("")
def list_careers(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    ensure_career_catalog_seeded(db)
    roles = list(
        db.scalars(
            select(CareerRole)
            .where(
                or_(
                    CareerRole.created_by_user_id.is_(None),
                    CareerRole.created_by_user_id == current_user.id,
                )
            )
            .order_by(asc(CareerRole.is_custom), asc(CareerRole.title))
        ).all()
    )
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    skills = list(
        db.scalars(
            select(UserSkill)
            .where(UserSkill.user_id == current_user.id)
            .order_by(asc(UserSkill.skill_name))
        ).all()
    )

    primary_role = ""
    if profile:
        if profile.primary_career_role:
            primary_role = profile.primary_career_role
        else:
            target_roles = safe_json_loads(profile.target_roles_json, [])
            primary_role = target_roles[0] if target_roles else ""

    return {
        "roles": [_map_role(r).model_dump() for r in roles],
        "skills": [
            {
                "id": s.id,
                "skillName": s.skill_name,
                "skillKey": s.skill_key,
                "selfReportedLevel": s.self_reported_level,
                "verifiedScore": s.verified_score,
                "verificationCount": s.verification_count,
                "source": s.source,
                "lastAssessedAt": s.last_assessed_at.isoformat() if s.last_assessed_at else None,
                "updatedAt": s.updated_at.isoformat(),
            }
            for s in skills
        ],
        "primaryRole": primary_role,
        "primaryCareerRole": primary_role,
    }


@router.post("/custom", status_code=status.HTTP_201_CREATED)
def create_custom_role(
    body: CustomCareerRoleRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    title = body.title.strip()
    category = body.category.strip() or "Custom Track"
    try:
        generated = generate_custom_career_role(
            title=title, category=category, description=body.description.strip()
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    slug_base = normalize_skill_key(title) or "custom-role"
    slug = f"custom-{current_user.id}-{slug_base}-{uuid.uuid4().hex[:6]}"
    created = CareerRole(
        slug=slug,
        title=title,
        category=category,
        description=generated.description,
        essential_skills_json=json_dumps([s.model_dump() for s in generated.essentialSkills]),
        recommended_tech_json=json_dumps(generated.recommendedTech),
        is_custom=True,
        created_by_user_id=current_user.id,
    )
    db.add(created)
    db.flush()
    log_activity(db, current_user.id, "career_role", f"Added custom role: {created.title}", category)
    db.commit()
    db.refresh(created)
    return {"role": _map_role(created).model_dump()}


@router.post("/primary", response_model=OkResponse)
def set_primary_role(
    body: PrimaryCareerRoleRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    clean_title = body.roleTitle.strip()
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    if profile:
        roles = safe_json_loads(profile.target_roles_json, [])
        if not any(r.lower() == clean_title.lower() for r in roles):
            roles = [clean_title, *roles]
        profile.primary_career_role = clean_title
        profile.target_roles_json = json_dumps(roles)
        profile.updated_at = datetime.utcnow()
    else:
        db.add(
            CareerProfile(
                user_id=current_user.id,
                primary_career_role=clean_title,
                target_roles_json=json_dumps([clean_title]),
            )
        )
    log_activity(db, current_user.id, "career_role", f"Set primary target: {clean_title}")
    db.commit()
    return OkResponse(ok=True)
