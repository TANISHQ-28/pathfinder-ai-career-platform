"""Career Progress Analytics Dashboard schemas."""

from __future__ import annotations

from typing import List, Optional

from app.schemas.common import ApiModel


class SkillDistributionBucket(ApiModel):
    label: str
    count: int


class ProgressRecordPoint(ApiModel):
    id: int
    readinessScore: int
    roadmapCompletionPct: int
    assessmentAvgPct: Optional[int] = None
    projectsCompleted: int
    skillsVerified: int
    recordedAt: str


class ActivityLogItem(ApiModel):
    id: int
    actionType: str
    title: str
    detail: str
    createdAt: str


class ProgressDashboardSummary(ApiModel):
    overallReadinessScore: Optional[int] = None
    roadmapCompletionPct: int
    completedMilestones: int
    inProgressMilestones: int
    totalMilestones: int
    completedTasks: int
    totalTasks: int
    projectsCompleted: int
    projectsInProgress: int
    projectsTotal: int
    assessmentAveragePct: Optional[int] = None
    assessmentAttemptsCount: int
    skillsTotal: int
    skillsVerifiedCount: int
    skillDistribution: List[SkillDistributionBucket]
    interviewSessionsCount: int
    interviewAveragePct: Optional[int] = None
    supportingEvidenceWeightedAvg: Optional[int] = None
    interviewCompetencyCount: int = 0
    masteredSkillsCount: int = 0
    persistentWeaknessesCount: int = 0
    pendingAdaptationsCount: int = 0
    history: List[ProgressRecordPoint]
    recentActivity: List[ActivityLogItem]
