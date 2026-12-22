"""Deterministic, idempotent skill evidence ingestion service (Phase 2.1).

Design guarantees:
- Zero Gemini API calls — all weighting, normalization, and aggregation are deterministic.
- Immutable append-only ledger: existing `(user_id, source_type, source_id, skill_key)`
  rows are never overwritten after grading.
- Difficulty-aware assessment weighting & caps without inflating raw quiz percentages.
- Interview evaluations are stored strictly as supporting evidence (weight 0.6) and NEVER
  modify `UserSkill.verified_score` or `UserSkill.self_reported_level`.
- Every database query explicitly scopes by `user_id` because FastAPI's direct PostgreSQL
  connection may bypass Supabase RLS.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.entities import AssessmentAttempt, InterviewSession, SkillEvidenceEvent, User
from app.schemas.assessments import AssessmentAnswerResult
from app.schemas.interviews import InterviewAnswerEvaluation, InterviewQuestionItem
from app.utils.json_helpers import clamp_pct, normalize_skill_key

ASSESSMENT_DIFFICULTY_WEIGHTS: Dict[str, float] = {
    "Beginner": 0.75,
    "Intermediate": 1.0,
    "Advanced": 1.15,
}
ASSESSMENT_DIFFICULTY_CAPS: Dict[str, int] = {
    "Beginner": 70,
    "Intermediate": 100,
    "Advanced": 100,
}
ASSESSMENT_DIFFICULTY_RANK: Dict[str, int] = {
    "Beginner": 0,
    "Intermediate": 1,
    "Advanced": 2,
}

INTERVIEW_EVIDENCE_WEIGHT: float = 0.6
MIN_QUESTIONS_FOR_SUBSKILL: int = 2


@dataclass(frozen=True)
class QualifyingAssessmentSkill:
    """Skill extracted from a graded assessment attempt (primary topic or >=2 question tag)."""

    skill_key: str
    skill_name: str
    raw_score: int
    normalized_score: int
    evidence_weight: float
    difficulty: str
    is_primary_topic: bool
    question_count: int
    correct_count: int
    was_created: bool
    previous_max_difficulty: Optional[str]


def normalize_difficulty(difficulty: Optional[str]) -> str:
    cleaned = (difficulty or "").strip().title()
    if cleaned in ASSESSMENT_DIFFICULTY_RANK:
        return cleaned
    return "Intermediate"


def compute_assessment_evidence_score(raw_score: int, difficulty: str) -> Tuple[int, float, int]:
    """Return `(normalized_score, evidence_weight, difficulty_cap)` for an assessment score.

    Raw percentages are never inflated above what the learner earned. Beginner quizzes
    are capped at 70 normalized proficiency so foundational recall is not mistaken for
    Intermediate/Advanced mastery.
    """
    diff = normalize_difficulty(difficulty)
    clamped = clamp_pct(raw_score)
    cap = ASSESSMENT_DIFFICULTY_CAPS[diff]
    weight = ASSESSMENT_DIFFICULTY_WEIGHTS[diff]
    normalized = min(clamped, cap)
    return normalized, weight, cap


def get_previous_max_assessment_difficulty(
    db: Session,
    *,
    user_id: int,
    skill_key: str,
) -> Optional[str]:
    """Return the highest difficulty level previously assessed for a user's skill."""
    rows = list(
        db.scalars(
            select(SkillEvidenceEvent.difficulty).where(
                SkillEvidenceEvent.user_id == user_id,
                SkillEvidenceEvent.source_type == "assessment",
                SkillEvidenceEvent.skill_key == skill_key,
            )
        ).all()
    )
    if not rows:
        return None
    return max(
        (normalize_difficulty(d) for d in rows),
        key=lambda d: ASSESSMENT_DIFFICULTY_RANK.get(d, 0),
    )


def _insert_evidence_if_absent(
    db: Session,
    *,
    user: User,
    skill_key: str,
    skill_name: str,
    source_type: str,
    source_id: int,
    difficulty: str,
    raw_score: int,
    normalized_score: int,
    evidence_weight: float,
    sub_metrics: Dict[str, Any],
) -> Tuple[SkillEvidenceEvent, bool]:
    """Idempotently append an immutable evidence event; returns `(event, was_created)`."""
    existing = db.scalar(
        select(SkillEvidenceEvent).where(
            SkillEvidenceEvent.user_id == user.id,
            SkillEvidenceEvent.source_type == source_type,
            SkillEvidenceEvent.source_id == source_id,
            SkillEvidenceEvent.skill_key == skill_key,
        )
    )
    if existing:
        return existing, False

    event = SkillEvidenceEvent(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        skill_key=skill_key,
        skill_name=skill_name.strip()[:120],
        source_type=source_type,
        source_id=source_id,
        difficulty=normalize_difficulty(difficulty),
        raw_score=clamp_pct(raw_score),
        normalized_score=clamp_pct(normalized_score),
        evidence_weight=round(float(evidence_weight), 4),
        sub_metrics=sub_metrics,
    )
    try:
        with db.begin_nested():
            db.add(event)
            db.flush()
        return event, True
    except IntegrityError:
        # Handle concurrent duplicate submission cleanly using the unique constraint
        existing_after = db.scalar(
            select(SkillEvidenceEvent).where(
                SkillEvidenceEvent.user_id == user.id,
                SkillEvidenceEvent.source_type == source_type,
                SkillEvidenceEvent.source_id == source_id,
                SkillEvidenceEvent.skill_key == skill_key,
            )
        )
        if existing_after:
            return existing_after, False
        raise


def record_assessment_evidence(
    db: Session,
    *,
    user: User,
    attempt: AssessmentAttempt,
    results: Sequence[AssessmentAnswerResult],
    score_pct: int,
    correct_count: int,
) -> Tuple[List[SkillEvidenceEvent], List[QualifyingAssessmentSkill]]:
    """Persist immutable evidence for an assessment topic and qualifying sub-skill tags.

    Per-question `skillTag` evidence is recorded ONLY when at least
    `MIN_QUESTIONS_FOR_SUBSKILL` (2) graded questions share the normalized tag and it differs
    from the primary attempt topic.
    """
    diff = normalize_difficulty(attempt.difficulty)
    events: List[SkillEvidenceEvent] = []
    qualifying: List[QualifyingAssessmentSkill] = []

    primary_name = attempt.topic.strip()
    primary_key = normalize_skill_key(primary_name)
    if primary_key:
        prev_max_diff = get_previous_max_assessment_difficulty(
            db, user_id=user.id, skill_key=primary_key
        )
        raw_primary = clamp_pct(score_pct)
        norm_primary, weight_primary, cap_primary = compute_assessment_evidence_score(
            raw_primary, diff
        )
        ev, created = _insert_evidence_if_absent(
            db,
            user=user,
            skill_key=primary_key,
            skill_name=primary_name,
            source_type="assessment",
            source_id=attempt.id,
            difficulty=diff,
            raw_score=raw_primary,
            normalized_score=norm_primary,
            evidence_weight=weight_primary,
            sub_metrics={
                "isPrimaryTopic": True,
                "questionCount": int(attempt.total_questions),
                "correctCount": int(correct_count),
                "difficultyCap": cap_primary,
                "capped": raw_primary > cap_primary,
            },
        )
        events.append(ev)
        qualifying.append(
            QualifyingAssessmentSkill(
                skill_key=primary_key,
                skill_name=primary_name,
                raw_score=raw_primary,
                normalized_score=norm_primary,
                evidence_weight=weight_primary,
                difficulty=diff,
                is_primary_topic=True,
                question_count=int(attempt.total_questions),
                correct_count=int(correct_count),
                was_created=created,
                previous_max_difficulty=prev_max_diff,
            )
        )

    # Group graded results by normalized per-question skillTag (excluding primary topic)
    grouped: Dict[str, List[AssessmentAnswerResult]] = defaultdict(list)
    tag_display_names: Dict[str, str] = {}
    for res in results:
        tag_name = (res.skillTag or "").strip()
        tag_key = normalize_skill_key(tag_name)
        if not tag_key or tag_key == primary_key:
            continue
        grouped[tag_key].append(res)
        tag_display_names.setdefault(tag_key, tag_name)

    for tag_key, tag_results in sorted(grouped.items()):
        if len(tag_results) < MIN_QUESTIONS_FOR_SUBSKILL:
            continue
        prev_max_diff = get_previous_max_assessment_difficulty(
            db, user_id=user.id, skill_key=tag_key
        )
        tag_raw = clamp_pct(sum(r.scoreEarned for r in tag_results) / len(tag_results))
        tag_correct = sum(1 for r in tag_results if r.isCorrect)
        tag_norm, tag_weight, tag_cap = compute_assessment_evidence_score(tag_raw, diff)
        tag_name = tag_display_names[tag_key]
        ev, created = _insert_evidence_if_absent(
            db,
            user=user,
            skill_key=tag_key,
            skill_name=tag_name,
            source_type="assessment",
            source_id=attempt.id,
            difficulty=diff,
            raw_score=tag_raw,
            normalized_score=tag_norm,
            evidence_weight=tag_weight,
            sub_metrics={
                "isPrimaryTopic": False,
                "parentTopic": primary_name,
                "questionCount": len(tag_results),
                "correctCount": tag_correct,
                "difficultyCap": tag_cap,
                "capped": tag_raw > tag_cap,
            },
        )
        events.append(ev)
        qualifying.append(
            QualifyingAssessmentSkill(
                skill_key=tag_key,
                skill_name=tag_name,
                raw_score=tag_raw,
                normalized_score=tag_norm,
                evidence_weight=tag_weight,
                difficulty=diff,
                is_primary_topic=False,
                question_count=len(tag_results),
                correct_count=tag_correct,
                was_created=created,
                previous_max_difficulty=prev_max_diff,
            )
        )

    return events, qualifying


def record_interview_evidence(
    db: Session,
    *,
    user: User,
    session_row: InterviewSession,
    questions: Sequence[InterviewQuestionItem],
    evaluations: Sequence[InterviewAnswerEvaluation],
) -> List[SkillEvidenceEvent]:
    """Persist interview competency evaluations strictly as supporting evidence (weight 0.6).

    Never reads or modifies `UserSkill`, so interview evaluations cannot overwrite
    assessment-verified scores or independently unlock HIGH diagnosis confidence.
    """
    q_by_id = {q.id: q for q in questions}
    grouped: Dict[str, List[InterviewAnswerEvaluation]] = defaultdict(list)
    display_names: Dict[str, str] = {}

    for ev in evaluations:
        q = q_by_id.get(ev.questionId)
        comp_name = (q.competency if q else "").strip()
        comp_key = normalize_skill_key(comp_name)
        if not comp_key:
            continue
        grouped[comp_key].append(ev)
        display_names.setdefault(comp_key, comp_name)

    diff = normalize_difficulty(session_row.difficulty)
    stored: List[SkillEvidenceEvent] = []
    for comp_key, comp_evals in sorted(grouped.items()):
        count = len(comp_evals)
        avg_overall = clamp_pct(sum(e.overallScore for e in comp_evals) / count)
        answered_count = sum(1 for e in comp_evals if (e.userAnswer or "").strip())
        event, _created = _insert_evidence_if_absent(
            db,
            user=user,
            skill_key=comp_key,
            skill_name=display_names[comp_key],
            source_type="interview",
            source_id=session_row.id,
            difficulty=diff,
            raw_score=avg_overall,
            normalized_score=avg_overall,
            evidence_weight=INTERVIEW_EVIDENCE_WEIGHT,
            sub_metrics={
                "focus": session_row.focus,
                "questionCount": count,
                "answeredCount": answered_count,
                "avgCorrectness": clamp_pct(sum(e.correctness for e in comp_evals) / count),
                "avgClarity": clamp_pct(sum(e.clarity for e in comp_evals) / count),
                "avgRelevance": clamp_pct(sum(e.relevance for e in comp_evals) / count),
                "avgDepth": clamp_pct(sum(e.depth for e in comp_evals) / count),
                "supportingOnly": True,
            },
        )
        stored.append(event)

    return stored


def list_user_evidence_events(
    db: Session,
    *,
    user_id: int,
    skill_key: Optional[str] = None,
    source_type: Optional[str] = None,
    limit: int = 50,
) -> List[SkillEvidenceEvent]:
    """Owner-scoped read helper for immutable skill evidence events."""
    stmt = select(SkillEvidenceEvent).where(SkillEvidenceEvent.user_id == user_id)
    if skill_key:
        stmt = stmt.where(SkillEvidenceEvent.skill_key == normalize_skill_key(skill_key))
    if source_type in ("assessment", "interview"):
        stmt = stmt.where(SkillEvidenceEvent.source_type == source_type)
    stmt = stmt.order_by(desc(SkillEvidenceEvent.created_at), desc(SkillEvidenceEvent.id)).limit(
        max(1, min(200, int(limit)))
    )
    return list(db.scalars(stmt).all())
