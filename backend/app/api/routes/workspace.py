"""Workspace persistence routes (profile, analysis, completed IDs, banner, messages)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy import asc, delete, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import CareerAnalysis, CareerProfile, MentorMessage, User
from app.schemas.common import OkResponse
from app.schemas.workspace import (
    BannerUpdateRequest,
    ChatMessageSchema,
    DiagnosticProfile,
    MessagesUpdateRequest,
    ProgressUpdateRequest,
    WorkspaceResponse,
)
from app.services.progress_service import record_progress_snapshot
from app.services.roadmap_history_service import sync_completed_task_ids
from app.utils.json_helpers import json_dumps, safe_json_loads

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.get("", response_model=WorkspaceResponse)
def get_workspace(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    profile_row = db.scalar(
        select(CareerProfile).where(CareerProfile.user_id == current_user.id)
    )
    analysis_row = db.scalar(
        select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id)
    )
    message_rows = list(
        db.scalars(
            select(MentorMessage)
            .where(MentorMessage.user_id == current_user.id)
            .order_by(asc(MentorMessage.id))
        ).all()
    )

    profile = None
    if profile_row:
        profile = DiagnosticProfile(
            status=profile_row.status,
            statusDetail=profile_row.status_detail,
            recentActivities=safe_json_loads(profile_row.recent_activities_json, []),
            recentWorkSummary=profile_row.recent_work_summary,
            primaryStruggle=profile_row.primary_struggle,
            struggleDetail=profile_row.struggle_detail,
            targetRoles=safe_json_loads(profile_row.target_roles_json, []),
            experienceHorizon=profile_row.experience_horizon,
            weeklyHours=profile_row.weekly_hours,
            timelineWeeks=profile_row.timeline_weeks,
            uploadedResume=safe_json_loads(profile_row.uploaded_resume_json, None),
            education=profile_row.education or "",
            academicYearOrExp=profile_row.academic_year_or_exp or "",
            careerInterests=safe_json_loads(profile_row.career_interests_json, []),
            achievements=safe_json_loads(profile_row.achievements_json, []),
            primaryCareerRole=profile_row.primary_career_role or "",
        )

    messages = [
        ChatMessageSchema(
            id=m.client_id,
            role="assistant" if m.role == "assistant" else "user",
            content=m.content,
            timestamp=int(m.created_at.timestamp() * 1000) if m.created_at else None,
            persona=m.persona if m.persona in ("senior", "strict", "future") else None,
            isVoice=bool(m.is_voice),
            roadmapUpdated=safe_json_loads(m.roadmap_updated_json, None),
            suggestedRoadmapChange=safe_json_loads(m.suggested_roadmap_change_json, None),
        )
        for m in message_rows
    ]

    return WorkspaceResponse(
        profile=profile,
        analysis=safe_json_loads(analysis_row.analysis_json if analysis_row else None, None),
        completedIds=safe_json_loads(analysis_row.completed_ids_json if analysis_row else None, []),
        milestoneStatuses=safe_json_loads(
            analysis_row.milestone_statuses_json if analysis_row else None, {}
        ),
        lastUpdateBanner=safe_json_loads(
            analysis_row.last_update_banner_json if analysis_row else None, None
        ),
        messages=messages,
    )


@router.put("/progress", response_model=OkResponse)
def update_progress(
    body: ProgressUpdateRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    analysis_row = db.scalar(
        select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id)
    )
    if analysis_row:
        trimmed = body.completedIds[:500]
        analysis_row.completed_ids_json = json_dumps(trimmed)
        analysis_row.updated_at = datetime.utcnow()
        sync_completed_task_ids(db, user_id=current_user.id, completed_ids=trimmed)
        record_progress_snapshot(db, current_user.id)
        db.commit()
    return OkResponse(ok=True)


@router.put("/banner", response_model=OkResponse)
def update_banner(
    body: BannerUpdateRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    analysis_row = db.scalar(
        select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id)
    )
    if analysis_row:
        analysis_row.last_update_banner_json = (
            json_dumps(body.banner.model_dump()) if body.banner else None
        )
        analysis_row.updated_at = datetime.utcnow()
        db.commit()
    return OkResponse(ok=True)


@router.put("/messages", response_model=OkResponse)
def replace_messages(
    body: MessagesUpdateRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    db.execute(delete(MentorMessage).where(MentorMessage.user_id == current_user.id))
    for msg in body.messages[-60:]:
        db.add(
            MentorMessage(
                user_id=current_user.id,
                client_id=msg.id,
                role=msg.role,
                content=msg.content,
                persona=msg.persona,
                is_voice=bool(msg.isVoice),
                roadmap_updated_json=(
                    json_dumps(msg.roadmapUpdated.model_dump()) if msg.roadmapUpdated else None
                ),
                suggested_roadmap_change_json=(
                    json_dumps(msg.suggestedRoadmapChange.model_dump())
                    if msg.suggestedRoadmapChange
                    else None
                ),
            )
        )
    db.commit()
    return OkResponse(ok=True)


@router.delete("/messages", response_model=OkResponse)
def clear_messages(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    db.execute(delete(MentorMessage).where(MentorMessage.user_id == current_user.id))
    db.commit()
    return OkResponse(ok=True)
