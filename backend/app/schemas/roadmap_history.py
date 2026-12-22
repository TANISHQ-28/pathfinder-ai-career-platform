"""Schemas for saved career roadmaps, normalized milestones, and diagnostic assessment history."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, MilestoneStatus


class RoadmapMilestoneRecord(ApiModel):
    id: int
    roadmapId: int
    weekNumber: Optional[int] = None
    milestoneKey: str
    milestoneType: Literal["week", "task", "project_milestone"]
    title: str
    detail: str = ""
    category: Optional[str] = None
    estimatedHours: Optional[int] = None
    status: MilestoneStatus
    isCompleted: bool
    completedAt: Optional[str] = None
    updatedAt: str


class SavedRoadmapSummary(ApiModel):
    id: int
    assessmentId: Optional[int] = None
    parentRoadmapId: Optional[int] = None
    title: str
    targetRoles: List[str] = Field(default_factory=list)
    source: Literal["diagnosis", "customization", "mentor", "adaptive"]
    changeSummary: Optional[str] = None
    adaptationReason: Optional[Dict[str, Any]] = None
    isActive: bool
    totalWeeks: int
    completedWeeks: int
    totalTasks: int
    completedTasks: int
    completionPct: int
    createdAt: str
    updatedAt: str


class SavedRoadmapDetail(SavedRoadmapSummary):
    analysis: Dict[str, Any]
    completedIds: List[str] = Field(default_factory=list)
    milestoneStatuses: Dict[str, MilestoneStatus] = Field(default_factory=dict)
    milestones: List[RoadmapMilestoneRecord] = Field(default_factory=list)


class UpdateRoadmapMilestoneRequest(ApiModel):
    status: Optional[MilestoneStatus] = None
    isCompleted: Optional[bool] = None


class CareerAssessmentSnapshot(ApiModel):
    id: int
    responses: Dict[str, Any] = Field(default_factory=dict)
    resultSummary: Dict[str, Any] = Field(default_factory=dict)
    targetRoles: List[str] = Field(default_factory=list)
    weeklyHours: int
    timelineWeeks: int
    createdAt: str
