"""Dedicated Skill Assessment API routes."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import AssessmentAttempt, CareerAssessment, User, UserSkill
from app.schemas.assessments import (
    AssessmentQuestion,
    GenerateAssessmentRequest,
    SubmitAssessmentRequest,
)
from app.services.adaptive_service import evaluate_and_propose_adaptation
from app.services.assessment_service import (
    apply_verified_skill_update,
    generate_assessment_questions,
    grade_assessment_submission,
)
from app.services.evidence_service import record_assessment_evidence
from app.services.gemini_client import format_gemini_error
from app.services.progress_service import log_activity, record_progress_snapshot
from app.utils.json_helpers import json_dumps, normalize_skill_key, safe_json_loads

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assessments", tags=["assessments"])


def _map_attempt(row: AssessmentAttempt) -> dict:
    return {
        "id": row.id,
        "topic": row.topic,
        "targetRole": row.target_role,
        "difficulty": row.difficulty,
        "questions": safe_json_loads(row.questions_json, []),
        "answers": safe_json_loads(row.answers_json, None),
        "scorePct": row.score_pct,
        "correctCount": row.correct_count,
        "totalQuestions": row.total_questions,
        "status": row.status,
        "createdAt": row.created_at.isoformat(),
    }


@router.get("")
def list_assessments(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(AssessmentAttempt)
            .where(AssessmentAttempt.user_id == current_user.id)
            .order_by(desc(AssessmentAttempt.created_at))
            .limit(30)
        ).all()
    )
    return {"attempts": [_map_attempt(r) for r in rows]}


@router.get("/history")
def list_diagnostic_assessment_history(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """List past diagnostic career assessment responses & summaries for the current user."""
    rows = list(
        db.scalars(
            select(CareerAssessment)
            .where(CareerAssessment.user_id == current_user.id)
            .order_by(desc(CareerAssessment.created_at), desc(CareerAssessment.id))
            .limit(30)
        ).all()
    )
    return {
        "assessments": [
            {
                "id": r.id,
                "responses": r.responses or {},
                "resultSummary": r.result_summary or {},
                "targetRoles": list(r.target_roles or []),
                "weeklyHours": r.weekly_hours,
                "timelineWeeks": r.timeline_weeks,
                "createdAt": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_assessment(
    body: GenerateAssessmentRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    try:
        questions = generate_assessment_questions(
            topic=body.topic.strip(),
            target_role=body.targetRole.strip(),
            difficulty=body.difficulty,
            question_count=body.questionCount,
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc

    if len(questions) < 3:
        raise HTTPException(
            status_code=502, detail="Could not generate assessment questions. Please retry."
        )

    attempt = AssessmentAttempt(
        user_id=current_user.id,
        topic=body.topic.strip(),
        target_role=body.targetRole.strip(),
        difficulty=body.difficulty,
        questions_json=json_dumps([q.model_dump() for q in questions]),
        answers_json=None,
        score_pct=None,
        correct_count=None,
        total_questions=len(questions),
        status="in_progress",
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)
    return {"attempt": _map_attempt(attempt)}


@router.post("/{attempt_id}/submit")
def submit_assessment(
    attempt_id: int,
    body: SubmitAssessmentRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    attempt = db.scalar(
        select(AssessmentAttempt).where(
            AssessmentAttempt.id == attempt_id,
            AssessmentAttempt.user_id == current_user.id,
        )
    )
    if not attempt:
        raise HTTPException(status_code=404, detail="Assessment attempt not found.")
    if attempt.status == "completed":
        return {"attempt": _map_attempt(attempt)}

    raw_questions = safe_json_loads(attempt.questions_json, [])
    questions = [AssessmentQuestion.model_validate(q) for q in raw_questions]

    results, score_pct, correct_count = grade_assessment_submission(
        questions=questions,
        submitted=body.answers,
    )

    attempt.answers_json = json_dumps([r.model_dump() for r in results])
    attempt.score_pct = score_pct
    attempt.correct_count = correct_count
    attempt.status = "completed"

    _events, qualifying_skills = record_assessment_evidence(
        db,
        user=current_user,
        attempt=attempt,
        results=results,
        score_pct=score_pct,
        correct_count=correct_count,
    )

    updated_skill: UserSkill | None = None
    for q_skill in qualifying_skills:
        if q_skill.was_created:
            skill_row = apply_verified_skill_update(
                db,
                user_id=current_user.id,
                skill_name=q_skill.skill_name,
                new_score=q_skill.raw_score,
                difficulty=q_skill.difficulty,
                previous_max_difficulty=q_skill.previous_max_difficulty,
            )
            if q_skill.is_primary_topic:
                updated_skill = skill_row
        elif q_skill.is_primary_topic:
            updated_skill = db.scalar(
                select(UserSkill).where(
                    UserSkill.user_id == current_user.id,
                    UserSkill.skill_key == normalize_skill_key(attempt.topic),
                )
            )

    if updated_skill is None:
        updated_skill = apply_verified_skill_update(
            db,
            user_id=current_user.id,
            skill_name=attempt.topic,
            new_score=score_pct,
            difficulty=attempt.difficulty,
        )
    log_activity(
        db,
        current_user.id,
        "assessment",
        f"Completed {attempt.topic} assessment ({score_pct}%)",
        f"{attempt.difficulty} · {correct_count}/{attempt.total_questions} passed",
    )
    record_progress_snapshot(db, current_user.id)
    db.commit()
    db.refresh(attempt)

    response_payload = {
        "attempt": _map_attempt(attempt),
        "verifiedSkill": {
            "id": updated_skill.id,
            "skillName": updated_skill.skill_name,
            "verifiedScore": updated_skill.verified_score,
            "selfReportedLevel": updated_skill.self_reported_level,
        },
    }

    # Non-fatal deterministic evaluation hook (never auto-applies; 0 Gemini calls)
    try:
        evaluate_and_propose_adaptation(db, user=current_user)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.warning(
            "Adaptive evaluation hook failed after assessment %s submission",
            attempt_id,
            exc_info=True,
        )

    return response_payload
