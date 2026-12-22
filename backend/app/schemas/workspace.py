"""Workspace, profile, analysis, and mentor message schemas."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, MentorPersona, MilestoneStatus


class UploadedResumeInfo(ApiModel):
    fileName: str
    fileType: str
    extractedSkills: List[str] = Field(default_factory=list)


class DiagnosticProfile(ApiModel):
    status: str = "College Student"
    statusDetail: str = ""
    recentActivities: List[str] = Field(default_factory=list)
    recentWorkSummary: str = ""
    primaryStruggle: str = ""
    struggleDetail: str = ""
    targetRoles: List[str] = Field(default_factory=list)
    targetRole: Optional[str] = None
    experienceHorizon: str = "Internship / Co-op"
    weeklyHours: int = Field(default=12, ge=1, le=80)
    timelineWeeks: int = Field(default=6, ge=1, le=52)
    uploadedResume: Optional[UploadedResumeInfo] = None
    education: str = ""
    academicYearOrExp: str = ""
    careerInterests: List[str] = Field(default_factory=list)
    achievements: List[str] = Field(default_factory=list)
    primaryCareerRole: str = ""


class UpdateBannerState(ApiModel):
    summary: str
    source: Literal["mentor", "roadmap"] = "roadmap"
    unseen: bool = False


class RoadmapUpdateMeta(ApiModel):
    summary: str
    updatedAt: int


class SuggestedRoadmapChangeMeta(ApiModel):
    summary: str
    instruction: str


class ChatMessageSchema(ApiModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    timestamp: Optional[int] = None
    persona: Optional[MentorPersona] = None
    isVoice: bool = False
    roadmapUpdated: Optional[RoadmapUpdateMeta] = None
    suggestedRoadmapChange: Optional[SuggestedRoadmapChangeMeta] = None


class WorkspaceResponse(ApiModel):
    profile: Optional[DiagnosticProfile] = None
    analysis: Optional[Dict[str, Any]] = None
    completedIds: List[str] = Field(default_factory=list)
    milestoneStatuses: Dict[str, MilestoneStatus] = Field(default_factory=dict)
    lastUpdateBanner: Optional[UpdateBannerState] = None
    messages: List[ChatMessageSchema] = Field(default_factory=list)


class ProgressUpdateRequest(ApiModel):
    completedIds: List[str] = Field(default_factory=list, max_length=500)


class BannerUpdateRequest(ApiModel):
    banner: Optional[UpdateBannerState] = None


class MessagesUpdateRequest(ApiModel):
    messages: List[ChatMessageSchema] = Field(default_factory=list)
