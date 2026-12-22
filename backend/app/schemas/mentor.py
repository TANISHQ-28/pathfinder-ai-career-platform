"""Voice-enabled AI Career Mentor schemas."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import Field

from app.schemas.common import ApiModel, MentorPersona
from app.schemas.workspace import DiagnosticProfile


class MentorTurnInput(ApiModel):
    role: Literal["user", "assistant"]
    content: str


class MentorChatRequest(ApiModel):
    messages: List[MentorTurnInput] = Field(..., min_length=1)
    profile: Optional[DiagnosticProfile] = None
    analysis: Optional[Dict[str, Any]] = None
    completedTaskIds: List[str] = Field(default_factory=list)
    persona: MentorPersona = "senior"
    voiceMode: bool = False
