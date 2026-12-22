"""Roadmap customization and milestone status schemas."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import Field

from app.schemas.common import ApiModel, MilestoneStatus
from app.schemas.diagnosis import PortfolioProject, RoadmapWeek
from app.schemas.workspace import DiagnosticProfile


class RoadmapUpdatePayload(ApiModel):
    changeSummary: str
    roadmap: List[RoadmapWeek]
    projects: List[PortfolioProject]


class CustomizeRoadmapRequest(ApiModel):
    instruction: str = Field(..., min_length=2, max_length=2000)
    profile: Optional[DiagnosticProfile] = None
    analysis: Dict[str, Any]
    completedTaskIds: List[str] = Field(default_factory=list)
    source: str = "roadmap"


class UpdateMilestoneStatusRequest(ApiModel):
    weekNumber: int = Field(..., ge=1, le=52)
    status: MilestoneStatus
