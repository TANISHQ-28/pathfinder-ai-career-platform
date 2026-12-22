"""Resume extraction and career diagnosis generation routes."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import (
    AssessmentAttempt,
    CareerAnalysis,
    CareerProfile,
    InterviewSession,
    User,
    UserProject,
    UserSkill,
)
from app.schemas.diagnosis import AnalyzeRequest, ResumeExtractRequest
from app.services.diagnosis_service import generate_career_diagnosis, get_normalized_target_roles
from app.services.gemini_client import format_gemini_error
from app.services.progression_service import get_user_skill_progressions
from app.services.progress_service import log_activity, record_progress_snapshot
from app.services.resume_service import extract_resume_background
from app.services.roadmap_history_service import (
    create_assessment_snapshot,
    create_roadmap_snapshot,
)
from app.utils.json_helpers import json_dumps, normalize_skill_key

router = APIRouter(tags=["diagnosis"])


@router.post("/extract-resume")
def extract_resume(
    body: ResumeExtractRequest,
    _current_user: User = Depends(require_auth),
):
    try:
        extracted = extract_resume_background(
            file_name=body.fileName or "document",
            mime_type=body.mimeType,
            base64_data=body.base64Data,
            text_content=body.textContent,
        )
        return {"extracted": extracted.model_dump()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc


@router.post("/analyze")
def analyze_career(
    body: AnalyzeRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    profile = body.profile
    roles = get_normalized_target_roles(profile)
    if not roles:
        raise HTTPException(status_code=400, detail="Please select at least one target career role.")
    resume_skills = profile.uploadedResume.extractedSkills if profile.uploadedResume else []
    if not profile.recentWorkSummary.strip() and not resume_skills:
        raise HTTPException(
            status_code=400,
            detail="Please upload a resume/notes or briefly type what you have been studying or building.",
        )

    # Pass real stored skills (including quiz-verified scores) & completed assessments for grounded AI guidance
    stored_skills = [
        {
            "skill_name": s.skill_name,
            "self_reported_level": s.self_reported_level,
            "verified_score": s.verified_score,
            "source": s.source,
        }
        for s in db.scalars(select(UserSkill).where(UserSkill.user_id == current_user.id)).all()
    ]
    completed_assessments = [
        {
            "topic": a.topic,
            "difficulty": a.difficulty,
            "score_pct": a.score_pct,
        }
        for a in db.scalars(
            select(AssessmentAttempt)
            .where(
                AssessmentAttempt.user_id == current_user.id,
                AssessmentAttempt.status == "completed",
            )
            .order_by(desc(AssessmentAttempt.created_at))
            .limit(8)
        ).all()
    ]

    # Gather supporting interview summaries & read-only progression states (never verifying)
    interview_summaries = [
        {
            "focus": iv.focus,
            "difficulty": iv.difficulty,
            "overall_score": iv.overall_score,
            "target_role": iv.target_role,
        }
        for iv in db.scalars(
            select(InterviewSession)
            .where(
                InterviewSession.user_id == current_user.id,
                InterviewSession.status == "completed",
            )
            .order_by(desc(InterviewSession.created_at))
            .limit(5)
        ).all()
    ]
    progression_overview = get_user_skill_progressions(db, user_id=current_user.id)
    progression_dicts = [
        {
            "skillName": s.skillName,
            "state": s.state,
            "evidenceBasis": s.evidenceBasis,
            "assessmentAvg": s.assessmentAvg,
            "interviewAvg": s.interviewAvg,
            "maxDifficulty": s.maxDifficulty,
        }
        for s in progression_overview.skills
    ]

    try:
        analysis = generate_career_diagnosis(
            profile,
            user_skills=stored_skills,
            recent_assessments=completed_assessments,
            interview_summaries=interview_summaries,
            skill_progressions=progression_dicts,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    now = datetime.utcnow()
    profile_row = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    if not profile_row:
        profile_row = CareerProfile(user_id=current_user.id)
        db.add(profile_row)
    profile_row.status = profile.status or "College Student"
    profile_row.status_detail = profile.statusDetail or ""
    profile_row.recent_activities_json = json_dumps(profile.recentActivities or [])
    profile_row.recent_work_summary = profile.recentWorkSummary or ""
    profile_row.primary_struggle = profile.primaryStruggle or ""
    profile_row.struggle_detail = profile.struggleDetail or ""
    profile_row.target_roles_json = json_dumps(roles)
    profile_row.experience_horizon = profile.experienceHorizon or "Internship / Co-op"
    profile_row.weekly_hours = int(profile.weeklyHours or 12)
    profile_row.timeline_weeks = int(profile.timelineWeeks or 6)
    profile_row.uploaded_resume_json = (
        json_dumps(profile.uploadedResume.model_dump()) if profile.uploadedResume else None
    )
    if not profile_row.primary_career_role and roles:
        profile_row.primary_career_role = roles[0]
    profile_row.updated_at = now

    analysis_row = db.scalar(
        select(CareerAnalysis).where(CareerAnalysis.user_id == current_user.id)
    )
    if not analysis_row:
        analysis_row = CareerAnalysis(
            user_id=current_user.id,
            analysis_json=json_dumps(analysis.model_dump()),
            completed_ids_json="[]",
            milestone_statuses_json="{}",
            last_update_banner_json=None,
        )
        db.add(analysis_row)
    else:
        analysis_row.analysis_json = json_dumps(analysis.model_dump())
        analysis_row.completed_ids_json = "[]"
        analysis_row.milestone_statuses_json = "{}"
        analysis_row.last_update_banner_json = None
        analysis_row.updated_at = now

    # Sync detected/existing skills without ever overwriting verified_score
    source = "resume" if resume_skills else "self"
    seen_keys: set[str] = set()
    for skill_name in [*(s.name for s in analysis.skills.existing), *resume_skills]:
        key = normalize_skill_key(skill_name)
        if not key or key in seen_keys:
            continue
        seen_keys.add(key)
        existing_skill = db.scalar(
            select(UserSkill).where(
                UserSkill.user_id == current_user.id,
                UserSkill.skill_key == key,
            )
        )
        if not existing_skill:
            db.add(
                UserSkill(
                    user_id=current_user.id,
                    skill_name=skill_name.strip(),
                    skill_key=key,
                    self_reported_level=60,
                    verified_score=None,
                    verification_count=0,
                    source=source,
                )
            )

    # Sync diagnosis projects into dedicated workspace without duplicating existing keys
    for proj in analysis.projects:
        pkey = f"diag-{normalize_skill_key(proj.id or proj.title) or 'project'}"
        exists = db.scalar(
            select(UserProject.id).where(
                UserProject.user_id == current_user.id,
                UserProject.project_key == pkey,
            )
        )
        if not exists:
            db.add(
                UserProject(
                    user_id=current_user.id,
                    project_key=pkey,
                    title=proj.title,
                    description=proj.tagline,
                    problem_solved=proj.problemStatement,
                    difficulty="Intermediate",
                    estimated_time="2–3 weeks",
                    skills_json=json_dumps(proj.skillGapsClosed),
                    deliverables_json=json_dumps(proj.techStack),
                    checklist_json=json_dumps([m.model_dump() for m in proj.milestones]),
                    checked_steps_json="[]",
                    extensions_json=json_dumps([proj.portfolioPitch] if proj.portfolioPitch else []),
                    status="not_started",
                    resume_bullet="",
                    source="diagnosis",
                )
            )

    # Persist immutable diagnostic assessment snapshot + new versioned roadmap & milestones
    analysis_dict = analysis.model_dump()
    assessment_snapshot = create_assessment_snapshot(
        db,
        user=current_user,
        responses=profile.model_dump(),
        analysis_dict=analysis_dict,
        target_roles=roles,
        weekly_hours=int(profile.weeklyHours or 12),
        timeline_weeks=int(profile.timelineWeeks or 6),
    )
    roadmap_snapshot = create_roadmap_snapshot(
        db,
        user=current_user,
        analysis_dict=analysis_dict,
        source="diagnosis",
        target_roles=roles,
        assessment_id=assessment_snapshot.id,
    )

    log_activity(
        db,
        current_user.id,
        "diagnosis",
        "Generated career diagnosis & roadmap",
        f"Target: {', '.join(roles)}",
    )
    record_progress_snapshot(db, current_user.id)
    db.commit()

    return {
        "analysis": analysis_dict,
        "roadmapId": roadmap_snapshot.id,
        "assessmentId": assessment_snapshot.id,
    }
