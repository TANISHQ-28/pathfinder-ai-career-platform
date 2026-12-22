"""Personalized Project Workspace API routes."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, desc, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import CareerProfile, User, UserProject, UserSkill
from app.schemas.common import OkResponse
from app.schemas.projects import PatchProjectRequest, RecommendProjectsRequest
from app.services.gemini_client import format_gemini_error
from app.services.progress_service import log_activity, record_progress_snapshot
from app.services.project_service import generate_resume_bullet, recommend_gap_projects
from app.utils.json_helpers import json_dumps, normalize_skill_key, safe_json_loads

router = APIRouter(prefix="/projects", tags=["projects"])


def _map_project(row: UserProject) -> dict:
    return {
        "id": row.id,
        "projectKey": row.project_key,
        "title": row.title,
        "description": row.description,
        "problemSolved": row.problem_solved,
        "difficulty": row.difficulty,
        "estimatedTime": row.estimated_time,
        "skills": safe_json_loads(row.skills_json, []),
        "deliverables": safe_json_loads(row.deliverables_json, []),
        "checklist": safe_json_loads(row.checklist_json, []),
        "checkedSteps": safe_json_loads(row.checked_steps_json, []),
        "extensions": safe_json_loads(row.extensions_json, []),
        "status": row.status,
        "resumeBullet": row.resume_bullet,
        "source": row.source,
        "createdAt": row.created_at.isoformat(),
        "updatedAt": row.updated_at.isoformat(),
    }


@router.get("")
def list_projects(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(UserProject)
            .where(UserProject.user_id == current_user.id)
            .order_by(desc(UserProject.updated_at))
        ).all()
    )
    return {"projects": [_map_project(r) for r in rows]}


@router.post("/recommend", status_code=status.HTTP_201_CREATED)
def recommend_projects(
    body: RecommendProjectsRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    target_role = (body.targetRole or "").strip()
    if not target_role and profile:
        target_role = profile.primary_career_role or ""
        if not target_role:
            roles = safe_json_loads(profile.target_roles_json, [])
            target_role = roles[0] if roles else ""
    if not target_role:
        target_role = "Software Engineer"

    focus_skills = [s.strip() for s in body.focusSkills if s.strip()]
    if not focus_skills:
        skill_rows = list(
            db.scalars(select(UserSkill).where(UserSkill.user_id == current_user.id)).all()
        )
        focus_skills = [
            s.skill_name
            for s in skill_rows
            if (s.verified_score if s.verified_score is not None else s.self_reported_level) < 75
        ][:5]

    existing_rows = list(
        db.scalars(select(UserProject).where(UserProject.user_id == current_user.id)).all()
    )
    existing_titles = [p.title for p in existing_rows]

    try:
        generated = recommend_gap_projects(
            target_role=target_role,
            focus_skills=focus_skills,
            existing_titles=existing_titles,
            count=body.count,
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    created_list = []
    for item in generated:
        pkey = f"rec-{normalize_skill_key(item.title)[:24]}-{uuid.uuid4().hex[:6]}"
        proj = UserProject(
            user_id=current_user.id,
            project_key=pkey,
            title=item.title.strip(),
            description=item.description.strip(),
            problem_solved=item.problemSolved.strip(),
            difficulty=item.difficulty,
            estimated_time=item.estimatedTime.strip() or "2 weeks",
            skills_json=json_dumps(item.skills),
            deliverables_json=json_dumps(item.deliverables),
            checklist_json=json_dumps([c.model_dump() for c in item.checklist]),
            checked_steps_json="[]",
            extensions_json=json_dumps(item.extensions),
            status="not_started",
            resume_bullet="",
            source="recommended",
        )
        db.add(proj)
        db.flush()
        created_list.append(_map_project(proj))

    log_activity(
        db,
        current_user.id,
        "project",
        f"Generated {len(created_list)} gap-targeted project(s)",
        target_role,
    )
    db.commit()
    return {"projects": created_list}


@router.patch("/{project_id}")
def patch_project(
    project_id: int,
    body: PatchProjectRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    proj = db.scalar(
        select(UserProject).where(
            UserProject.id == project_id,
            UserProject.user_id == current_user.id,
        )
    )
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")

    previous_status = proj.status
    if body.status is not None:
        proj.status = body.status
    if body.checkedSteps is not None:
        proj.checked_steps_json = json_dumps(body.checkedSteps)
    if body.resumeBullet is not None:
        proj.resume_bullet = body.resumeBullet.strip()[:500]
    proj.updated_at = datetime.utcnow()

    if body.status is not None and body.status != previous_status:
        label = (
            "Completed project"
            if body.status == "completed"
            else "Started project"
            if body.status == "in_progress"
            else "Updated project status"
        )
        log_activity(db, current_user.id, "project", f"{label}: {proj.title}")
        record_progress_snapshot(db, current_user.id)

    db.commit()
    db.refresh(proj)
    return {"project": _map_project(proj)}


@router.post("/{project_id}/resume-bullet")
def create_resume_bullet(
    project_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    proj = db.scalar(
        select(UserProject).where(
            UserProject.id == project_id,
            UserProject.user_id == current_user.id,
        )
    )
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")

    try:
        bullet = generate_resume_bullet(
            title=proj.title,
            description=proj.description,
            problem_solved=proj.problem_solved,
            skills=safe_json_loads(proj.skills_json, []),
            deliverables=safe_json_loads(proj.deliverables_json, []),
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    proj.resume_bullet = bullet
    proj.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(proj)
    return {"project": _map_project(proj), "resumeBullet": bullet}


@router.delete("/{project_id}", response_model=OkResponse)
def remove_project(
    project_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    db.execute(
        delete(UserProject).where(
            UserProject.id == project_id,
            UserProject.user_id == current_user.id,
        )
    )
    db.commit()
    return OkResponse(ok=True)
