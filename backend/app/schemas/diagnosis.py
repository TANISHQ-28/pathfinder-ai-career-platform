"""Resume extraction and full career diagnosis structured schemas."""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, RoadmapCategory
from app.schemas.workspace import DiagnosticProfile


class ResumeExtractRequest(ApiModel):
    fileName: Optional[str] = "document"
    mimeType: str
    base64Data: Optional[str] = None
    textContent: Optional[str] = None


class ResumeExtractionResult(ApiModel):
    status: str
    summary: str
    detectedSkills: List[str] = Field(default_factory=list)
    suggestedRoles: List[str] = Field(default_factory=list)


class StudyRule(ApiModel):
    title: str
    detail: str


class RecommendedPath(ApiModel):
    title: str
    fitSummary: str
    keyDifferentiator: str
    readinessTimeline: str
    roleRank: Optional[Literal["primary", "alternative"]] = None
    evidenceBasis: Optional[str] = None
    assumptionsOrUncertainty: Optional[str] = None
    whyNotNowOrTradeoff: Optional[str] = None


class ExistingSkill(ApiModel):
    name: str
    currentLevel: str
    evidence: str
    gapStatus: Optional[Literal["strong", "needs_improvement"]] = None
    verificationNote: Optional[str] = None


class MissingSkill(ApiModel):
    name: str
    priority: Literal["Core", "High", "Supporting"] = "High"
    whyItMatters: str
    estimatedWeeks: str
    learningResources: Optional[List[str]] = None
    demonstratedStatus: Optional[Literal["missing", "needs_improvement", "not_demonstrated"]] = None
    howToPractice: Optional[str] = None
    successCriteria: Optional[str] = None
    nextStepAfter: Optional[str] = None


class MomentumAudit(ApiModel):
    headline: str
    summary: str
    whatWorked: List[str]
    whatStalled: List[str]
    honestVerdict: str


class StudyApproach(ApiModel):
    strategyName: str
    coreShift: str
    weeklySplit: str
    actionRules: List[StudyRule]


class SkillsSection(ApiModel):
    existing: List[ExistingSkill]
    missing: List[MissingSkill]


class RoadmapTask(ApiModel):
    id: str
    title: str
    detail: str
    estimatedHours: int = Field(ge=1, le=40)
    category: RoadmapCategory = "Build"
    whyItMatters: Optional[str] = None
    practiceMethod: Optional[str] = None
    successCriteria: Optional[str] = None
    nextStep: Optional[str] = None


class RoadmapWeek(ApiModel):
    weekNumber: int
    title: str
    focusArea: str
    milestoneOutcome: str
    estimatedHours: int
    tasks: List[RoadmapTask]
    topics: Optional[List[str]] = None
    requiredSkills: Optional[List[str]] = None
    resources: Optional[List[str]] = None
    phase: Optional[str] = None
    learningObjective: Optional[str] = None
    prerequisites: Optional[List[str]] = None


class ProjectMilestone(ApiModel):
    id: str
    text: str


class PortfolioProject(ApiModel):
    id: str
    title: str
    tagline: str
    problemStatement: str
    skillGapsClosed: List[str]
    techStack: List[str]
    milestones: List[ProjectMilestone]
    portfolioPitch: str


class CareerAnalysisPayload(ApiModel):
    momentumAudit: MomentumAudit
    studyApproach: StudyApproach
    recommendedPaths: List[RecommendedPath]
    skills: SkillsSection
    roadmap: List[RoadmapWeek]
    projects: List[PortfolioProject]
    primaryDirection: Optional[str] = None
    guidanceConfidence: Optional[Literal["high", "medium", "low"]] = None
    inputLimitations: Optional[List[str]] = None
    nextImmediateAction: Optional[str] = None


class CareerAnalysisResponse(CareerAnalysisPayload):
    generatedAt: str


class AnalyzeRequest(ApiModel):
    profile: DiagnosticProfile
