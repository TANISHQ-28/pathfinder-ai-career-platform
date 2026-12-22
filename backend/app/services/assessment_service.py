"""Dedicated Skill Assessment generation, deterministic MCQ grading, and verified proficiency rules."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import UserSkill
from app.schemas.assessments import (
    AssessmentAnswerInput,
    AssessmentAnswerResult,
    AssessmentQuestion,
    AssessmentQuestionsPayload,
    PracticalGradePayload,
)
from app.services.evidence_service import (
    ASSESSMENT_DIFFICULTY_RANK,
    compute_assessment_evidence_score,
    normalize_difficulty,
)
from app.services.gemini_client import generate_structured_json
from app.utils.json_helpers import clamp_pct, normalize_skill_key


def generate_assessment_questions(
    *,
    topic: str,
    target_role: str,
    difficulty: str,
    question_count: int,
    client=None,
) -> List[AssessmentQuestion]:
    """Generate mixed MCQ and practical knowledge questions for a skill assessment."""
    count = max(3, min(6, int(question_count or 5)))
    prompt = (
        f"Create a {count}-question {difficulty} technical skill assessment on \"{topic}\" "
        f"for someone targeting \"{target_role}\".\n"
        "- Include mostly multiple-choice questions ('mcq' with exactly 4 distinct options and 0-based correctIndex) "
        "and 1 concise practical/scenario question ('practical', empty options array, correctIndex -1, "
        "with 3-5 rubricKeywords).\n"
        "- Include a clear teaching explanation for every question.\n"
        f"- Set skillTag to \"{topic}\" (or the specific tested sub-skill)."
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You author rigorous, fair, unambiguous technical skill assessments with clear explanations."
        ),
        response_model=AssessmentQuestionsPayload,
        client=client,
    )

    cleaned: List[AssessmentQuestion] = []
    for idx, q in enumerate(payload.questions[:count]):
        if not q.prompt.strip():
            continue
        is_practical = q.type == "practical"
        cleaned.append(
            AssessmentQuestion(
                id=(q.id or f"q{idx + 1}").strip(),
                type="practical" if is_practical else "mcq",
                prompt=q.prompt.strip(),
                options=[] if is_practical else [opt.strip() for opt in q.options[:4]],
                correctIndex=-1 if is_practical else max(0, min(3, int(q.correctIndex))),
                explanation=q.explanation.strip(),
                skillTag=(q.skillTag or topic).strip(),
                rubricKeywords=[k.strip() for k in q.rubricKeywords if k.strip()],
            )
        )
    return cleaned


def grade_practical_answer(
    *,
    question: AssessmentQuestion,
    answer_text: str,
    client=None,
) -> Tuple[int, str]:
    """Grade a practical free-text response via Gemini rubric with keyword fallback."""
    cleaned = answer_text.strip()
    if not cleaned:
        return 0, question.explanation or "No answer submitted."

    try:
        prompt = (
            f"Question: {question.prompt}\n"
            f"Reference guidance: {question.explanation}\n"
            f"Key concepts: {', '.join(question.rubricKeywords)}\n"
            f"Candidate answer: {cleaned[:2000]}\n\n"
            "Score strictly from 0 to 100 based on technical accuracy and completeness, "
            "and return brief constructive feedback."
        )
        graded = generate_structured_json(
            contents=prompt,
            system_instruction="You grade short practical engineering answers fairly and concisely.",
            response_model=PracticalGradePayload,
            client=client,
        )
        return clamp_pct(graded.scoreEarned), graded.feedback.strip() or question.explanation
    except Exception:
        keywords = [k.lower() for k in question.rubricKeywords if k.strip()]
        lower_ans = cleaned.lower()
        if keywords:
            matched = sum(1 for kw in keywords if kw in lower_ans)
            score = clamp_pct((matched / len(keywords)) * 100)
        else:
            score = 60 if len(cleaned) >= 40 else 30
        return score, question.explanation or "Evaluated against key rubric concepts."


def grade_assessment_submission(
    *,
    questions: List[AssessmentQuestion],
    submitted: List[AssessmentAnswerInput],
    client=None,
) -> Tuple[List[AssessmentAnswerResult], int, int]:
    """Grade MCQ deterministically and practical items via rubric; returns (results, score_pct, correct_count)."""
    by_id: Dict[str, AssessmentAnswerInput] = {a.questionId: a for a in submitted}
    results: List[AssessmentAnswerResult] = []
    total_score = 0
    correct_count = 0

    for q in questions:
        ans = by_id.get(q.id)
        if q.type == "mcq":
            sel = ans.selectedIndex if ans and ans.selectedIndex is not None else -1
            is_correct = sel == q.correctIndex
            earned = 100 if is_correct else 0
            if is_correct:
                correct_count += 1
            user_text = q.options[sel] if 0 <= sel < len(q.options) else ""
            results.append(
                AssessmentAnswerResult(
                    questionId=q.id,
                    skillTag=q.skillTag,
                    type="mcq",
                    userAnswer=user_text,
                    selectedIndex=sel if sel >= 0 else None,
                    isCorrect=is_correct,
                    scoreEarned=earned,
                    explanation=q.explanation,
                )
            )
            total_score += earned
        else:
            text_val = (ans.textAnswer if ans else "").strip()
            earned, feedback = grade_practical_answer(
                question=q, answer_text=text_val, client=client
            )
            is_correct = earned >= 70
            if is_correct:
                correct_count += 1
            results.append(
                AssessmentAnswerResult(
                    questionId=q.id,
                    skillTag=q.skillTag,
                    type="practical",
                    userAnswer=text_val,
                    selectedIndex=None,
                    isCorrect=is_correct,
                    scoreEarned=earned,
                    explanation=feedback,
                )
            )
            total_score += earned

    overall = clamp_pct(total_score / len(questions)) if questions else 0
    return results, overall, correct_count


def apply_verified_skill_update(
    db: Session,
    *,
    user_id: int,
    skill_name: str,
    new_score: int,
    difficulty: str = "Intermediate",
    previous_max_difficulty: Optional[str] = None,
) -> UserSkill:
    """Update ONLY verified_score with difficulty-aware caps and recency blending.

    - Beginner assessments are capped at 70 normalized proficiency.
    - Lower-difficulty attempts relative to a learner's highest previously assessed
      difficulty use a dampened 25% latest / 75% previous blend instead of 65% / 35%.
    - Self-reported proficiency (`self_reported_level`) is never overwritten.
    """
    clean_name = skill_name.strip()
    skill_key = normalize_skill_key(clean_name)
    diff = normalize_difficulty(difficulty)
    normalized_score, _weight, _cap = compute_assessment_evidence_score(new_score, diff)
    now = datetime.utcnow()

    existing = db.scalar(
        select(UserSkill).where(
            UserSkill.user_id == user_id,
            UserSkill.skill_key == skill_key,
        )
    )

    if existing:
        if existing.verified_score is not None:
            is_lower_diff = (
                previous_max_difficulty is not None
                and ASSESSMENT_DIFFICULTY_RANK[diff]
                < ASSESSMENT_DIFFICULTY_RANK[normalize_difficulty(previous_max_difficulty)]
            )
            latest_weight = 0.25 if is_lower_diff else 0.65
            prev_weight = 1.0 - latest_weight
            weighted = clamp_pct(
                normalized_score * latest_weight + existing.verified_score * prev_weight
            )
        else:
            weighted = normalized_score
        existing.verified_score = weighted
        existing.verification_count = (existing.verification_count or 0) + 1
        existing.source = "assessment"
        existing.last_assessed_at = now
        existing.updated_at = now
        db.flush()
        return existing

    created = UserSkill(
        user_id=user_id,
        skill_name=clean_name,
        skill_key=skill_key,
        self_reported_level=40,
        verified_score=normalized_score,
        verification_count=1,
        source="assessment",
        last_assessed_at=now,
        updated_at=now,
    )
    db.add(created)
    db.flush()
    return created
