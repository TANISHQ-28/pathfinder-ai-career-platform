"""Pydantic schemas for Phase 2.1 evidence ledger and Phase 2.2A progression/adaptation types."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, DifficultyLevel

EvidenceSourceType = Literal["assessment", "interview"]

ProgressionState = Literal[
    "mastered",
    "improving",
    "steady",
    "declining",
    "persistent_weakness",
    "needs_verification",
]

EvidenceBasis = Literal[
    "assessment",
    "assessment_and_interview",
    "interview_only",
    "self_only",
]

AdaptationStatus = Literal["pending", "applied", "dismissed", "superseded"]

AdaptationTriggerType = Literal[
    "add_practice",
    "advance_topic",
    "add_revision",
    "deprioritize",
    "repace",
    "mixed",
]


class SkillEvidenceEventRecord(ApiModel):
    id: int
    skillKey: str
    skillName: str
    sourceType: EvidenceSourceType
    sourceId: int
    difficulty: DifficultyLevel
    rawScore: int = Field(ge=0, le=100)
    normalizedScore: int = Field(ge=0, le=100)
    evidenceWeight: float = Field(gt=0, le=2.0)
    subMetrics: Dict[str, Any] = Field(default_factory=dict)
    createdAt: str


class SkillProgressionSummary(ApiModel):
    """Public, owner-scoped deterministic progression summary for a single skill."""

    skillKey: str
    skillName: str
    state: ProgressionState
    evidenceBasis: EvidenceBasis
    verifiedScore: Optional[int] = Field(default=None, ge=0, le=100)
    selfReportedLevel: Optional[int] = Field(default=None, ge=0, le=100)
    weightedScore: Optional[int] = Field(default=None, ge=0, le=100)
    assessmentAvg: Optional[int] = Field(default=None, ge=0, le=100)
    interviewAvg: Optional[int] = Field(default=None, ge=0, le=100)
    assessmentCount: int = Field(default=0, ge=0)
    interviewCount: int = Field(default=0, ge=0)
    windowEventCount: int = Field(default=0, ge=0)
    maxDifficulty: Optional[DifficultyLevel] = None
    deltaPoints: Optional[int] = None
    daysSinceLastEvidence: Optional[int] = Field(default=None, ge=0)
    lastEventAt: Optional[str] = None
    confidenceNote: str
    lowSingleSignal: bool = False


class ProgressionCounts(ApiModel):
    mastered: int = 0
    improving: int = 0
    steady: int = 0
    declining: int = 0
    persistentWeakness: int = 0
    needsVerification: int = 0


class SkillProgressionOverview(ApiModel):
    skills: List[SkillProgressionSummary] = Field(default_factory=list)
    summary: ProgressionCounts = Field(default_factory=ProgressionCounts)


class RoadmapAdaptationRecord(ApiModel):
    """Public representation of a roadmap adaptation record (no internal user IDs)."""

    id: int
    baseRoadmapId: int
    resultRoadmapId: Optional[int] = None
    status: AdaptationStatus
    triggerType: AdaptationTriggerType
    triggerSignature: str
    triggerEventIds: List[int] = Field(default_factory=list)
    proposal: Dict[str, Any] = Field(default_factory=dict)
    usedLlm: bool = False
    createdAt: str
    resolvedAt: Optional[str] = None


class ApplyAdaptationRequest(ApiModel):
    useAiPolish: bool = False


class AdaptiveRecommendationsResponse(ApiModel):
    recommendations: List[RoadmapAdaptationRecord] = Field(default_factory=list)
    activeRoadmapId: Optional[int] = None


class EvaluateAdaptationResponse(ApiModel):
    created: bool
    recommendation: Optional[RoadmapAdaptationRecord] = None
    reason: Optional[str] = None


class ApplyAdaptationResponse(ApiModel):
    recommendation: RoadmapAdaptationRecord
    roadmapId: int
    changeSummary: str
    adaptationReason: Dict[str, Any] = Field(default_factory=dict)
    usedLlm: bool = False
    fallbackUsed: bool = False


class DismissAdaptationResponse(ApiModel):
    recommendation: RoadmapAdaptationRecord


class RoadmapLineageNode(ApiModel):
    id: int
    parentRoadmapId: Optional[int] = None
    title: str
    source: Literal["diagnosis", "customization", "mentor", "adaptive"]
    isActive: bool
    changeSummary: Optional[str] = None
    adaptationReason: Optional[Dict[str, Any]] = None
    createdAt: str
    updatedAt: str


class RoadmapLineageResponse(ApiModel):
    roadmapId: int
    lineage: List[RoadmapLineageNode] = Field(default_factory=list)
