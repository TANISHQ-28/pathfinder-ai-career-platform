"""Personalized Project Workspace schemas."""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, DifficultyLevel, ProjectStatus


class ProjectChecklistItem(ApiModel):
    id: str
    text: str


class GeneratedProjectItem(ApiModel):
    title: str
    description: str
    problemSolved: str
    difficulty: DifficultyLevel = "Intermediate"
    estimatedTime: str = "2 weeks"
    skills: List[str] = Field(default_factory=list)
    deliverables: List[str] = Field(default_factory=list)
    checklist: List[ProjectChecklistItem] = Field(default_factory=list)
    extensions: List[str] = Field(default_factory=list)


class GeneratedProjectsPayload(ApiModel):
    projects: List[GeneratedProjectItem]


class ResumeBulletPayload(ApiModel):
    bullet: str


class UserProjectRecord(ApiModel):
    id: int
    projectKey: str
    title: str
    description: str
    problemSolved: str
    difficulty: DifficultyLevel
    estimatedTime: str
    skills: List[str]
    deliverables: List[str]
    checklist: List[ProjectChecklistItem]
    checkedSteps: List[str]
    extensions: List[str]
    status: ProjectStatus
    resumeBullet: str
    source: Literal["diagnosis", "custom", "recommended"]
    createdAt: str
    updatedAt: str


class RecommendProjectsRequest(ApiModel):
    targetRole: Optional[str] = None
    focusSkills: List[str] = Field(default_factory=list)
    count: int = Field(default=2, ge=1, le=3)


class PatchProjectRequest(ApiModel):
    status: Optional[ProjectStatus] = None
    checkedSteps: Optional[List[str]] = None
    resumeBullet: Optional[str] = None
