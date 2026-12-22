"""Personalized Roadmap customization and milestone status routes."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, desc, select, update
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import CareerAnalysis, CareerRoadmap, RoadmapMilestone, User
from app.schemas.roadmap import CustomizeRoadmapRequest, UpdateMilestoneStatusRequest
from app.schemas.roadmap_history import UpdateRoadmapMilestoneRequest
from app.services.gemini_client import format_gemini_error
from app.services.progress_service import log_activity, record_progress_snapshot
from app.services.roadmap_history_service import (
    create_roadmap_snapshot,
    extract_roadmap_state_from_milestones,
    map_milestone,
    map_roadmap_summary,
    sync_career_analyses_cache,
    sync_week_milestone_status,
)
from app.services.roadmap_service import regenerate_roadmap_and_projects
from app.utils.json_helpers import json_dumps, safe_json_loads

router = APIRouter(prefix="/roadmap", tags=["roadmap"])
history_router = APIRouter(prefix="/roadmaps", tags=["roadmaps"])


@router.post("/customize")
def customize_roadmap(
    body: CustomizeRoadmapRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    try:
        updated = regenerate_roadmap_and_projects(
            profile=body.profile,
            analysis=body.analysis,
            completed_task_ids=body.completedTaskIds,
            adjustment_instructions=body.instruction.strip(),
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    valid_ids = {t.id for w in updated.roadmap for t in w.tasks} | {
        ms.id for p in updated.projects for ms in p.milestones
    }
    next_completed = [cid for cid in body.completedTaskIds if cid in valid_ids]
    banner_source = "mentor" if body.source == "mentor" else "roadmap"
    next_analysis = {
        **body.analysis,
        "roadmap": [w.model_dump() for w in updated.roadmap],
        "projects": [p.model_dump() for p in updated.projects],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }

    row = db.scalar(select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id))
    existing_week_statuses = safe_json_loads(row.milestone_statuses_json, {}) if row else {}
    target_roles = (
        list(body.profile.targetRoles)
        if body.profile and body.profile.targetRoles
        else []
    )
    roadmap_source = "mentor" if banner_source == "mentor" else "customization"

    roadmap_snapshot = create_roadmap_snapshot(
        db,
        user=current_user,
        analysis_dict=next_analysis,
        source=roadmap_source,
        target_roles=target_roles,
        change_summary=updated.changeSummary,
        completed_ids=next_completed,
        milestone_statuses=existing_week_statuses,
    )

    if row:
        row.analysis_json = json_dumps(next_analysis)
        row.completed_ids_json = json_dumps(next_completed)
        row.last_update_banner_json = json_dumps(
            {
                "summary": updated.changeSummary,
                "source": banner_source,
                "unseen": banner_source == "mentor",
            }
        )
        row.updated_at = datetime.utcnow()
        log_activity(db, current_user.id, "roadmap", "Customized roadmap", updated.changeSummary)
    db.commit()

    return {
        "roadmapId": roadmap_snapshot.id,
        "changeSummary": updated.changeSummary,
        "roadmap": [w.model_dump() for w in updated.roadmap],
        "projects": [p.model_dump() for p in updated.projects],
    }


@router.put("/milestone-status")
def update_milestone_status(
    body: UpdateMilestoneStatusRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id))
    if not row:
        raise HTTPException(status_code=404, detail="No active roadmap found.")

    current = safe_json_loads(row.milestone_statuses_json, {})
    current[str(body.weekNumber)] = body.status
    row.milestone_statuses_json = json_dumps(current)
    row.updated_at = datetime.utcnow()
    sync_week_milestone_status(
        db,
        user_id=current_user.id,
        week_number=body.weekNumber,
        status=body.status,
    )

    label = (
        "Completed"
        if body.status == "completed"
        else "In Progress"
        if body.status == "in_progress"
        else "Not Started"
    )
    log_activity(db, current_user.id, "roadmap", f"Week {body.weekNumber} marked {label}")
    record_progress_snapshot(db, current_user.id)
    db.commit()
    return {"milestoneStatuses": current}


# ─── Saved Roadmap History & Normalized Milestone Endpoints (owner-scoped) ───


def _get_owned_roadmap(db: Session, roadmap_id: int, user_id: int) -> CareerRoadmap:
    roadmap = db.scalar(
        select(CareerRoadmap).where(
            CareerRoadmap.id == roadmap_id,
            CareerRoadmap.user_id == user_id,
        )
    )
    if not roadmap:
        # Return 404 (not 403) so callers cannot enumerate other users' roadmap IDs
        raise HTTPException(status_code=404, detail="Roadmap not found.")
    return roadmap


def _load_owned_milestones(db: Session, roadmap_id: int, user_id: int) -> list[RoadmapMilestone]:
    return list(
        db.scalars(
            select(RoadmapMilestone)
            .where(
                RoadmapMilestone.roadmap_id == roadmap_id,
                RoadmapMilestone.user_id == user_id,
            )
            .order_by(asc(RoadmapMilestone.week_number), asc(RoadmapMilestone.id))
        ).all()
    )


@history_router.get("")
def list_saved_roadmaps(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """List all saved career roadmaps owned by the authenticated user (newest first)."""
    roadmaps = list(
        db.scalars(
            select(CareerRoadmap)
            .where(CareerRoadmap.user_id == current_user.id)
            .order_by(desc(CareerRoadmap.created_at), desc(CareerRoadmap.id))
            .limit(50)
        ).all()
    )
    if not roadmaps:
        return {"roadmaps": []}

    roadmap_ids = [r.id for r in roadmaps]
    all_milestones = list(
        db.scalars(
            select(RoadmapMilestone).where(
                RoadmapMilestone.user_id == current_user.id,
                RoadmapMilestone.roadmap_id.in_(roadmap_ids),
            )
        ).all()
    )
    grouped: dict[int, list[RoadmapMilestone]] = {rid: [] for rid in roadmap_ids}
    for ms in all_milestones:
        grouped.setdefault(ms.roadmap_id, []).append(ms)

    return {
        "roadmaps": [map_roadmap_summary(r, grouped.get(r.id, [])) for r in roadmaps],
    }


@history_router.get("/{roadmap_id}")
def get_saved_roadmap(
    roadmap_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Retrieve a specific saved roadmap and all its milestones for the authenticated user."""
    roadmap = _get_owned_roadmap(db, roadmap_id, current_user.id)
    milestones = _load_owned_milestones(db, roadmap.id, current_user.id)
    completed_ids, week_statuses = extract_roadmap_state_from_milestones(milestones)
    return {
        "roadmap": {
            **map_roadmap_summary(roadmap, milestones),
            "analysis": roadmap.analysis,
            "completedIds": completed_ids,
            "milestoneStatuses": week_statuses,
            "milestones": [map_milestone(m) for m in milestones],
        }
    }


@history_router.post("/{roadmap_id}/activate")
def activate_saved_roadmap(
    roadmap_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Set a previously generated roadmap as the user's active workspace roadmap."""
    roadmap = _get_owned_roadmap(db, roadmap_id, current_user.id)
    milestones = _load_owned_milestones(db, roadmap.id, current_user.id)

    db.execute(
        update(CareerRoadmap)
        .where(CareerRoadmap.user_id == current_user.id, CareerRoadmap.is_active.is_(True))
        .values(is_active=False, updated_at=datetime.now(timezone.utc))
    )
    db.flush()

    roadmap.is_active = True
    roadmap.updated_at = datetime.now(timezone.utc)
    sync_career_analyses_cache(
        db,
        user_id=current_user.id,
        roadmap=roadmap,
        milestones=milestones,
    )
    log_activity(db, current_user.id, "roadmap", f"Loaded saved roadmap: {roadmap.title}")
    db.commit()
    db.refresh(roadmap)

    completed_ids, week_statuses = extract_roadmap_state_from_milestones(milestones)
    return {
        "roadmap": {
            **map_roadmap_summary(roadmap, milestones),
            "analysis": roadmap.analysis,
            "completedIds": completed_ids,
            "milestoneStatuses": week_statuses,
            "milestones": [map_milestone(m) for m in milestones],
        }
    }


@history_router.patch("/{roadmap_id}/milestones/{milestone_key}")
def update_roadmap_milestone(
    roadmap_id: int,
    milestone_key: str,
    body: UpdateRoadmapMilestoneRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Update completion/status of an individual milestone owned by the authenticated user."""
    roadmap = _get_owned_roadmap(db, roadmap_id, current_user.id)
    milestone = db.scalar(
        select(RoadmapMilestone).where(
            RoadmapMilestone.roadmap_id == roadmap.id,
            RoadmapMilestone.user_id == current_user.id,
            RoadmapMilestone.milestone_key == milestone_key,
        )
    )
    if not milestone:
        raise HTTPException(status_code=404, detail="Milestone not found.")

    now = datetime.now(timezone.utc)
    if body.status is not None:
        milestone.status = body.status
        milestone.is_completed = body.status == "completed"
    elif body.isCompleted is not None:
        milestone.is_completed = body.isCompleted
        milestone.status = "completed" if body.isCompleted else "not_started"
    else:
        raise HTTPException(status_code=400, detail="Provide either status or isCompleted.")

    milestone.completed_at = now if milestone.is_completed else None
    milestone.updated_at = now
    db.flush()

    if roadmap.is_active:
        milestones = _load_owned_milestones(db, roadmap.id, current_user.id)
        sync_career_analyses_cache(
            db,
            user_id=current_user.id,
            roadmap=roadmap,
            milestones=milestones,
        )
        record_progress_snapshot(db, current_user.id)

    db.commit()
    db.refresh(milestone)
    return {"milestone": map_milestone(milestone)}
