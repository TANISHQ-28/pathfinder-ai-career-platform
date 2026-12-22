"""Shared Pydantic base models and literals."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict

MilestoneStatus = Literal["not_started", "in_progress", "completed"]
ProjectStatus = Literal["not_started", "in_progress", "completed"]
InterviewFocus = Literal["Technical", "Behavioral", "Project Deep-Dive"]
DifficultyLevel = Literal["Beginner", "Intermediate", "Advanced"]
MentorPersona = Literal["senior", "strict", "future"]
SkillImportance = Literal["Core", "Important", "Bonus"]
SkillSource = Literal["self", "resume", "assessment"]
RoadmapCategory = Literal["Build", "Learn", "Ship", "Practice"]


class ApiModel(BaseModel):
    """Base schema allowing alias/field population cleanly."""

    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class OkResponse(ApiModel):
    ok: bool = True
