"""Career Discovery Explorer schemas."""

from __future__ import annotations

from typing import List, Optional

from pydantic import AliasChoices, Field

from app.schemas.common import ApiModel, SkillImportance


class CareerRoleSkillReq(ApiModel):
    skill: str
    requiredProficiency: int = Field(default=75, ge=40, le=95)
    importance: SkillImportance = "Important"
    whyItMatters: str = ""
    suggestedResource: str = ""


class CareerRoleGenerated(ApiModel):
    description: str
    recommendedTech: List[str] = Field(default_factory=list)
    essentialSkills: List[CareerRoleSkillReq] = Field(default_factory=list)


class CareerRoleRecord(ApiModel):
    id: int
    slug: str
    title: str
    category: str
    description: str
    essentialSkills: List[CareerRoleSkillReq] = Field(default_factory=list)
    recommendedTech: List[str] = Field(default_factory=list)
    isCustom: bool = False
    createdByUserId: Optional[int] = None


class CustomCareerRoleRequest(ApiModel):
    title: str = Field(..., min_length=2, max_length=80)
    category: str = Field(default="Custom Track", max_length=60)
    description: str = Field(default="", max_length=600)


class PrimaryCareerRoleRequest(ApiModel):
    roleTitle: str = Field(
        ...,
        min_length=2,
        max_length=120,
        validation_alias=AliasChoices("roleTitle", "title"),
    )
