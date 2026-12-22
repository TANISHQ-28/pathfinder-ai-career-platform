"""User skill inventory and profile update schemas."""

from __future__ import annotations

from typing import List, Optional

from pydantic import Field

from app.schemas.common import ApiModel, SkillSource


class UserSkillRecord(ApiModel):
    id: int
    skillName: str
    skillKey: str
    selfReportedLevel: int
    verifiedScore: Optional[int] = None
    verificationCount: int
    source: SkillSource
    lastAssessedAt: Optional[str] = None
    updatedAt: str


class UpsertSkillRequest(ApiModel):
    skillName: str = Field(..., min_length=1, max_length=80)
    selfReportedLevel: int = Field(default=40, ge=0, le=100)
    source: SkillSource = "self"


class ProfileUpdateRequest(ApiModel):
    status: Optional[str] = None
    statusDetail: Optional[str] = None
    education: Optional[str] = None
    academicYearOrExp: Optional[str] = None
    primaryCareerRole: Optional[str] = None
    targetRoles: Optional[List[str]] = None
    experienceHorizon: Optional[str] = None
    weeklyHours: Optional[int] = Field(default=None, ge=1, le=80)
    timelineWeeks: Optional[int] = Field(default=None, ge=1, le=52)
    careerInterests: Optional[List[str]] = None
    achievements: Optional[List[str]] = None
    recentWorkSummary: Optional[str] = None
    primaryStruggle: Optional[str] = None
