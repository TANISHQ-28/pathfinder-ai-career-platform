"""AI-Powered Interview Preparation API routes."""

from __future__ import annotations

import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import CareerProfile, InterviewSession, User, UserProject, UserSkill
from app.schemas.interviews import (
    EvaluateInterviewRequest,
    GenerateInterviewRequest,
    InterviewQuestionItem,
)
from app.services.adaptive_service import evaluate_and_propose_adaptation
from app.services.evidence_service import record_interview_evidence
from app.services.gemini_client import format_gemini_error
from app.services.interview_service import (
    evaluate_interview_answers,
    generate_interview_questions,
)
from app.services.progress_service import log_activity
from app.utils.json_helpers import json_dumps, safe_json_loads

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/interviews", tags=["interviews"])


def _map_session(row: InterviewSession) -> dict:
    return {
        "id": row.id,
        "targetRole": row.target_role,
        "focus": row.focus,
        "difficulty": row.difficulty,
        "questions": safe_json_loads(row.questions_json, []),
        "evaluations": safe_json_loads(row.evaluations_json, None),
        "overallScore": row.overall_score,
        "recommendations": safe_json_loads(row.recommendations_json, []),
        "status": row.status,
        "createdAt": row.created_at.isoformat(),
        "updatedAt": row.updated_at.isoformat(),
    }


@router.get("")
def list_interviews(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(InterviewSession)
            .where(InterviewSession.user_id == current_user.id)
            .order_by(desc(InterviewSession.created_at))
            .limit(20)
        ).all()
    )
    return {"sessions": [_map_session(r) for r in rows]}


@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_interview(
    body: GenerateInterviewRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == current_user.id))
    skills = list(db.scalars(select(UserSkill).where(UserSkill.user_id == current_user.id)).all())
    projects = list(db.scalars(select(UserProject).where(UserProject.user_id == current_user.id)).all())

    skill_summary = ", ".join(
        f"{s.skill_name} (verified {s.verified_score}%)"
        if s.verified_score is not None
        else f"{s.skill_name} (self {s.self_reported_level}%)"
        for s in skills[:10]
    )
    project_summary = ", ".join(f"{p.title} [{p.status}]" for p in projects[:5])
    context_summary = (
        f"Education/Status: {profile.status if profile else 'Student'}\n"
        f"Skills: {skill_summary or 'Not yet recorded'}\n"
        f"Projects: {project_summary or 'None yet'}\n"
        f"Recent work: {profile.recent_work_summary if profile else 'N/A'}"
    )

    try:
        questions = generate_interview_questions(
            target_role=body.targetRole.strip(),
            focus=body.focus,
            difficulty=body.difficulty,
            context_summary=context_summary,
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    if len(questions) < 3:
        raise HTTPException(
            status_code=502, detail="Could not generate interview questions. Please retry."
        )

    session_row = InterviewSession(
        user_id=current_user.id,
        target_role=body.targetRole.strip(),
        focus=body.focus,
        difficulty=body.difficulty,
        questions_json=json_dumps([q.model_dump() for q in questions]),
        evaluations_json=None,
        overall_score=None,
        recommendations_json="[]",
        status="in_progress",
    )
    db.add(session_row)
    db.commit()
    db.refresh(session_row)
    response_payload = {"session": _map_session(session_row)}

    # Non-fatal deterministic evaluation hook (never auto-applies; 0 Gemini calls)
    try:
        evaluate_and_propose_adaptation(db, user=current_user)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.warning(
            "Adaptive evaluation hook failed after interview %s evaluation",
            session_id,
            exc_info=True,
        )

    return response_payload


@router.post("/{session_id}/evaluate")
def evaluate_interview(
    session_id: int,
    body: EvaluateInterviewRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    session_row = db.scalar(
        select(InterviewSession).where(
            InterviewSession.id == session_id,
            InterviewSession.user_id == current_user.id,
        )
    )
    if not session_row:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    if session_row.status == "completed":
        return {"session": _map_session(session_row)}

    raw_questions = safe_json_loads(session_row.questions_json, [])
    questions = [InterviewQuestionItem.model_validate(q) for q in raw_questions]

    try:
        evaluations, overall_score, recommendations = evaluate_interview_answers(
            target_role=session_row.target_role,
            focus=session_row.focus,
            questions=questions,
            answers=body.answers,
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    session_row.evaluations_json = json_dumps([e.model_dump() for e in evaluations])
    session_row.overall_score = overall_score
    session_row.recommendations_json = json_dumps(recommendations)
    session_row.status = "completed"
    session_row.updated_at = datetime.utcnow()
    db.flush()

    record_interview_evidence(
        db,
        user=current_user,
        session_row=session_row,
        questions=questions,
        evaluations=evaluations,
    )

    log_activity(
        db,
        current_user.id,
        "interview",
        f"Completed {session_row.focus} interview ({overall_score}%)",
        session_row.target_role,
    )
    db.commit()
    db.refresh(session_row)
    response_payload = {"session": _map_session(session_row)}

    # Non-fatal deterministic evaluation hook (never auto-applies; 0 Gemini calls)
    try:
        evaluate_and_propose_adaptation(db, user=current_user)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.warning(
            "Adaptive evaluation hook failed after interview %s evaluation",
            session_id,
            exc_info=True,
        )

    return response_payload
