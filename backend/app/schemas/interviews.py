"""AI Interview Preparation schemas."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, DifficultyLevel, InterviewFocus


class InterviewQuestionItem(ApiModel):
    id: str
    question: str
    competency: str
    difficulty: str
    hint: str = ""


class InterviewQuestionsPayload(ApiModel):
    questions: List[InterviewQuestionItem]


class InterviewAnswerEvaluation(ApiModel):
    questionId: str
    userAnswer: str
    correctness: int = Field(ge=0, le=100)
    clarity: int = Field(ge=0, le=100)
    relevance: int = Field(ge=0, le=100)
    depth: int = Field(ge=0, le=100)
    overallScore: int = Field(ge=0, le=100)
    feedback: str
    keyConcepts: List[str] = Field(default_factory=list)
    suggestedStructure: str


class InterviewEvaluationResultItem(ApiModel):
    questionId: str
    correctness: int = Field(ge=0, le=100)
    clarity: int = Field(ge=0, le=100)
    relevance: int = Field(ge=0, le=100)
    depth: int = Field(ge=0, le=100)
    overallScore: int = Field(ge=0, le=100)
    feedback: str
    keyConcepts: List[str] = Field(default_factory=list)
    suggestedStructure: str


class InterviewEvaluationPayload(ApiModel):
    evaluations: List[InterviewEvaluationResultItem]
    recommendations: List[str] = Field(default_factory=list)


class InterviewSessionRecord(ApiModel):
    id: int
    targetRole: str
    focus: InterviewFocus
    difficulty: DifficultyLevel
    questions: List[InterviewQuestionItem]
    evaluations: Optional[List[InterviewAnswerEvaluation]] = None
    overallScore: Optional[int] = None
    recommendations: List[str] = Field(default_factory=list)
    status: Literal["in_progress", "completed"]
    createdAt: str
    updatedAt: str


class GenerateInterviewRequest(ApiModel):
    targetRole: str = Field(..., min_length=2, max_length=120)
    focus: InterviewFocus = "Technical"
    difficulty: DifficultyLevel = "Intermediate"


class EvaluateInterviewRequest(ApiModel):
    answers: Dict[str, str] = Field(default_factory=dict)
