"""User skills inventory and enhanced profile routes."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, delete, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import CareerProfile, User, UserSkill
from app.schemas.common import OkResponse
from app.schemas.skills import ProfileUpdateRequest, UpsertSkillRequest
from app.services.progress_service import log_activity, record_progress_snapshot
from app.utils.json_helpers import clamp_pct, json_dumps, normalize_skill_key, safe_json_loads

router = APIRouter(tags=["skills", "profile"])


def _map_skill(s: UserSkill) -> dict:
    return {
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


@router.get("/skills")
def list_skills(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(UserSkill)
            .where(UserSkill.user_id == current_user.id)
            .order_by(asc(UserSkill.skill_name))
        ).all()
    )
    return {"skills": [_map_skill(s) for s in rows]}


@router.put("/skills")
def upsert_skill(
    body: UpsertSkillRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    clean_name = body.skillName.strip()
    skill_key = normalize_skill_key(clean_name)
    if not skill_key:
        raise HTTPException(status_code=400, detail="Valid skill name is required.")

    level = clamp_pct(body.selfReportedLevel)
    existing = db.scalar(
        select(UserSkill).where(
            UserSkill.user_id == current_user.id,
            UserSkill.skill_key == skill_key,
        )
    )
    if existing:
        existing.skill_name = clean_name
        existing.self_reported_level = level
        if existing.verified_score is None:
            existing.source = body.source
        existing.updated_at = datetime.utcnow()
        skill = existing
    else:
        skill = UserSkill(
            user_id=current_user.id,
            skill_name=clean_name,
            skill_key=skill_key,
            self_reported_level=level,
            verified_score=None,
            verification_count=0,
            source=body.source,
            updated_at=datetime.utcnow(),
        )
        db.add(skill)
    db.flush()
    record_progress_snapshot(db, current_user.id)
    db.commit()
    db.refresh(skill)
    return {"skill": _map_skill(skill)}


@router.delete("/skills/{skill_id}", response_model=OkResponse)
def remove_skill(
    skill_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    db.execute(
        delete(UserSkill).where(
            UserSkill.id == skill_id,
            UserSkill.user_id == current_user.id,
        )
    )
    db.commit()
    return OkResponse(ok=True)


@router.put("/profile", response_model=OkResponse)
def update_profile(
    body: ProfileUpdateRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    if not profile:
        profile = CareerProfile(user_id=current_user.id)
        db.add(profile)

    if body.status is not None:
        profile.status = body.status.strip()[:80]
    if body.statusDetail is not None:
        profile.status_detail = body.statusDetail.strip()[:200]
    if body.education is not None:
        profile.education = body.education.strip()[:160]
    if body.academicYearOrExp is not None:
        profile.academic_year_or_exp = body.academicYearOrExp.strip()[:120]
    if body.primaryCareerRole is not None:
        profile.primary_career_role = body.primaryCareerRole.strip()[:120]
    if body.targetRoles is not None:
        cleaned = [r.strip() for r in body.targetRoles if r.strip()][:8]
        profile.target_roles_json = json_dumps(cleaned)
    elif profile.primary_career_role:
        existing_roles = safe_json_loads(profile.target_roles_json, [])
        if not existing_roles:
            profile.target_roles_json = json_dumps([profile.primary_career_role])
    if body.experienceHorizon is not None:
        profile.experience_horizon = body.experienceHorizon.strip()[:100]
    if body.weeklyHours is not None:
        profile.weekly_hours = body.weeklyHours
    if body.timelineWeeks is not None:
        profile.timeline_weeks = body.timelineWeeks
    if body.careerInterests is not None:
        profile.career_interests_json = json_dumps([i.strip() for i in body.careerInterests if i.strip()][:12])
    if body.achievements is not None:
        profile.achievements_json = json_dumps([a.strip() for a in body.achievements if a.strip()][:15])
    if body.recentWorkSummary is not None:
        profile.recent_work_summary = body.recentWorkSummary.strip()[:2000]
    if body.primaryStruggle is not None:
        profile.primary_struggle = body.primaryStruggle.strip()[:300]

    profile.updated_at = datetime.utcnow()
    log_activity(db, current_user.id, "profile", "Updated career profile")
    record_progress_snapshot(db, current_user.id)
    db.commit()
    return OkResponse(ok=True)
