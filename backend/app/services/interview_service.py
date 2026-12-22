"""AI-Powered Interview Preparation generation and rubric evaluation service."""

from __future__ import annotations

from typing import Dict, List, Tuple

from app.schemas.interviews import (
    InterviewAnswerEvaluation,
    InterviewEvaluationPayload,
    InterviewQuestionItem,
    InterviewQuestionsPayload,
)
from app.services.gemini_client import generate_structured_json
from app.utils.json_helpers import clamp_pct


def generate_interview_questions(
    *,
    target_role: str,
    focus: str,
    difficulty: str,
    context_summary: str,
    client=None,
) -> List[InterviewQuestionItem]:
    """Generate exactly 5 personalized interview questions tailored to role, skills, projects, and gaps."""
    prompt = (
        f"Generate exactly 5 realistic {difficulty} {focus} interview questions for a candidate targeting "
        f"\"{target_role}\".\n\n"
        f"CANDIDATE CONTEXT:\n{context_summary}\n\n"
        "Each question must include a unique id (iq1..iq5), clear question text, competency tag, "
        "difficulty label, and a brief non-spoiling hint."
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You are a senior hiring interviewer crafting targeted, fair, role-specific questions."
        ),
        response_model=InterviewQuestionsPayload,
        client=client,
    )

    return [
        InterviewQuestionItem(
            id=(q.id or f"iq{idx + 1}").strip(),
            question=q.question.strip(),
            competency=(q.competency or focus).strip(),
            difficulty=(q.difficulty or difficulty).strip(),
            hint=q.hint.strip(),
        )
        for idx, q in enumerate(payload.questions[:5])
        if q.question.strip()
    ]


def evaluate_interview_answers(
    *,
    target_role: str,
    focus: str,
    questions: List[InterviewQuestionItem],
    answers: Dict[str, str],
    client=None,
) -> Tuple[List[InterviewAnswerEvaluation], int, List[str]]:
    """Evaluate user answers across correctness, clarity, relevance, and depth without overwriting user text."""
    transcript_blocks = []
    for idx, q in enumerate(questions):
        user_text = (answers.get(q.id) or "").strip()
        transcript_blocks.append(
            f"Q{idx + 1} (id={q.id}, competency={q.competency}): {q.question}\n"
            f"Candidate's actual answer: {user_text or '[No answer provided]'}"
        )

    prompt = (
        f"Evaluate these {focus} interview answers for the role \"{target_role}\".\n\n"
        + "\n\n".join(transcript_blocks)
        + "\n\nScore each answer 0-100 on correctness, clarity, relevance, depth, and overallScore. "
        "Provide constructive feedback, keyConcepts a strong answer should include, and a suggestedStructure "
        "(an outline—never pretend it is the user's answer). Include 3-4 overall recommendations."
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You are an objective technical interviewer providing structured rubric scores and actionable coaching."
        ),
        response_model=InterviewEvaluationPayload,
        client=client,
    )

    eval_map = {item.questionId: item for item in payload.evaluations}
    evaluations: List[InterviewAnswerEvaluation] = []
    for q in questions:
        raw_eval = eval_map.get(q.id)
        user_answer = (answers.get(q.id) or "").strip()
        if raw_eval:
            correctness = clamp_pct(raw_eval.correctness)
            clarity = clamp_pct(raw_eval.clarity)
            relevance = clamp_pct(raw_eval.relevance)
            depth = clamp_pct(raw_eval.depth)
            overall = clamp_pct(
                raw_eval.overallScore or (correctness + clarity + relevance + depth) / 4
            )
            evaluations.append(
                InterviewAnswerEvaluation(
                    questionId=q.id,
                    userAnswer=user_answer,
                    correctness=correctness,
                    clarity=clarity,
                    relevance=relevance,
                    depth=depth,
                    overallScore=overall,
                    feedback=raw_eval.feedback.strip(),
                    keyConcepts=[c.strip() for c in raw_eval.keyConcepts if c.strip()],
                    suggestedStructure=raw_eval.suggestedStructure.strip(),
                )
            )
        else:
            fallback_score = 40 if user_answer else 0
            evaluations.append(
                InterviewAnswerEvaluation(
                    questionId=q.id,
                    userAnswer=user_answer,
                    correctness=fallback_score,
                    clarity=fallback_score,
                    relevance=fallback_score,
                    depth=fallback_score,
                    overallScore=fallback_score,
                    feedback="Submit a more detailed response covering concrete trade-offs and examples."
                    if user_answer
                    else "No answer was submitted for this question.",
                    keyConcepts=[q.competency],
                    suggestedStructure="Context → Core approach → Trade-offs → Measurable outcome.",
                )
            )

    avg_score = (
        clamp_pct(sum(e.overallScore for e in evaluations) / len(evaluations))
        if evaluations
        else 0
    )
    recs = [r.strip() for r in payload.recommendations if r.strip()][:5]
    return evaluations, avg_score, recs
