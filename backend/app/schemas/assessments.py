"""Skill assessment generation, grading, and historical attempt schemas."""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, DifficultyLevel


class AssessmentQuestion(ApiModel):
    id: str
    type: Literal["mcq", "practical"] = "mcq"
    prompt: str
    options: List[str] = Field(default_factory=list)
    correctIndex: int = -1
    explanation: str = ""
    skillTag: str
    rubricKeywords: List[str] = Field(default_factory=list)


class AssessmentQuestionsPayload(ApiModel):
    questions: List[AssessmentQuestion]


class AssessmentAnswerInput(ApiModel):
    questionId: str
    selectedIndex: Optional[int] = None
    textAnswer: str = ""


class AssessmentAnswerResult(ApiModel):
    questionId: str
    skillTag: str
    type: Literal["mcq", "practical"]
    userAnswer: str
    selectedIndex: Optional[int] = None
    isCorrect: bool
    scoreEarned: int = Field(ge=0, le=100)
    explanation: str


class PracticalGradePayload(ApiModel):
    scoreEarned: int = Field(ge=0, le=100)
    feedback: str


class AssessmentAttemptRecord(ApiModel):
    id: int
    topic: str
    targetRole: str
    difficulty: DifficultyLevel
    questions: List[AssessmentQuestion]
    answers: Optional[List[AssessmentAnswerResult]] = None
    scorePct: Optional[int] = None
    correctCount: Optional[int] = None
    totalQuestions: int
    status: Literal["in_progress", "completed"]
    createdAt: str


class GenerateAssessmentRequest(ApiModel):
    topic: str = Field(..., min_length=1, max_length=80)
    targetRole: str = Field(default="Software Engineer", max_length=100)
    difficulty: DifficultyLevel = "Intermediate"
    questionCount: int = Field(default=5, ge=3, le=6)


class SubmitAssessmentRequest(ApiModel):
    answers: List[AssessmentAnswerInput]
