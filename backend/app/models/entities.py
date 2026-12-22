"""SQLAlchemy 2.0 declarative models for all 15 Pathfinder AI PostgreSQL tables.

Preserves all 12 baseline tables verbatim (`users` adds nullable `auth_user_id` UUID
for Supabase Auth linking) and adds 3 normalized history/milestone tables:
- `career_assessments` (diagnostic intake responses & result snapshots)
- `career_roadmaps` (versioned career roadmaps per user)
- `roadmap_milestones` (queryable weekly milestones, tasks & project milestones)
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

JSON_TYPE = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (Index("idx_users_auth_user_id", "auth_user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uid: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), nullable=True, unique=True
    )
    email: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    auth_provider: Mapped[str] = mapped_column(Text, nullable=False, server_default="email")
    password_hash: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    sessions: Mapped[List["SessionToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    career_profile: Mapped[Optional["CareerProfile"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    career_analysis: Mapped[Optional["CareerAnalysis"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    mentor_messages: Mapped[List["MentorMessage"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    custom_roles: Mapped[List["CareerRole"]] = relationship(
        back_populates="creator", cascade="all, delete-orphan"
    )
    skills: Mapped[List["UserSkill"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    assessment_attempts: Mapped[List["AssessmentAttempt"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    interview_sessions: Mapped[List["InterviewSession"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    projects: Mapped[List["UserProject"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    progress_records: Mapped[List["ProgressRecord"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    activity_logs: Mapped[List["ActivityLog"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    career_assessments: Mapped[List["CareerAssessment"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    career_roadmaps: Mapped[List["CareerRoadmap"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    roadmap_milestones: Mapped[List["RoadmapMilestone"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    skill_evidence_events: Mapped[List["SkillEvidenceEvent"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    roadmap_adaptations: Mapped[List["RoadmapAdaptation"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class SessionToken(Base):
    __tablename__ = "sessions"
    __table_args__ = (Index("idx_sessions_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="sessions")


class CareerProfile(Base):
    __tablename__ = "career_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="College Student")
    status_detail: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    recent_activities_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    recent_work_summary: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    primary_struggle: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    struggle_detail: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    target_roles_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    experience_horizon: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="Internship / Co-op"
    )
    weekly_hours: Mapped[int] = mapped_column(Integer, nullable=False, server_default="12")
    timeline_weeks: Mapped[int] = mapped_column(Integer, nullable=False, server_default="6")
    uploaded_resume_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    education: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    academic_year_or_exp: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    career_interests_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    achievements_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    primary_career_role: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="career_profile")


class CareerAnalysis(Base):
    __tablename__ = "career_analyses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    analysis_json: Mapped[str] = mapped_column(Text, nullable=False)
    completed_ids_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    milestone_statuses_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="{}")
    last_update_banner_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="career_analysis")


class MentorMessage(Base):
    __tablename__ = "mentor_messages"
    __table_args__ = (Index("idx_mentor_messages_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    client_id: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    persona: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_voice: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    roadmap_updated_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    suggested_roadmap_change_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="mentor_messages")


class CareerRole(Base):
    __tablename__ = "career_roles"
    __table_args__ = (Index("idx_career_roles_created_by", "created_by_user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    essential_skills_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    recommended_tech_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    is_custom: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    created_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    creator: Mapped[Optional["User"]] = relationship(back_populates="custom_roles")


class UserSkill(Base):
    __tablename__ = "user_skills"
    __table_args__ = (
        UniqueConstraint("user_id", "skill_key", name="idx_user_skills_user_key"),
        Index("idx_user_skills_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    skill_name: Mapped[str] = mapped_column(Text, nullable=False)
    skill_key: Mapped[str] = mapped_column(Text, nullable=False)
    self_reported_level: Mapped[int] = mapped_column(Integer, nullable=False, server_default="40")
    verified_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    verification_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    source: Mapped[str] = mapped_column(Text, nullable=False, server_default="self")
    last_assessed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=False), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="skills")


class AssessmentAttempt(Base):
    __tablename__ = "assessment_attempts"
    __table_args__ = (Index("idx_assessment_attempts_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    topic: Mapped[str] = mapped_column(Text, nullable=False)
    target_role: Mapped[str] = mapped_column(Text, nullable=False)
    difficulty: Mapped[str] = mapped_column(Text, nullable=False)
    questions_json: Mapped[str] = mapped_column(Text, nullable=False)
    answers_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    score_pct: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    correct_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="in_progress")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="assessment_attempts")


class InterviewSession(Base):
    __tablename__ = "interview_sessions"
    __table_args__ = (Index("idx_interview_sessions_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    target_role: Mapped[str] = mapped_column(Text, nullable=False)
    focus: Mapped[str] = mapped_column(Text, nullable=False)
    difficulty: Mapped[str] = mapped_column(Text, nullable=False)
    questions_json: Mapped[str] = mapped_column(Text, nullable=False)
    evaluations_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    overall_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    recommendations_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="in_progress")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="interview_sessions")


class UserProject(Base):
    __tablename__ = "user_projects"
    __table_args__ = (
        UniqueConstraint("user_id", "project_key", name="idx_user_projects_user_key"),
        Index("idx_user_projects_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    project_key: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    problem_solved: Mapped[str] = mapped_column(Text, nullable=False)
    difficulty: Mapped[str] = mapped_column(Text, nullable=False, server_default="Intermediate")
    estimated_time: Mapped[str] = mapped_column(Text, nullable=False, server_default="2 weeks")
    skills_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    deliverables_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    checklist_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    checked_steps_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    extensions_json: Mapped[str] = mapped_column(Text, nullable=False, server_default="[]")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="not_started")
    resume_bullet: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    source: Mapped[str] = mapped_column(Text, nullable=False, server_default="recommended")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="projects")


class ProgressRecord(Base):
    __tablename__ = "progress_records"
    __table_args__ = (Index("idx_progress_records_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    readiness_score: Mapped[int] = mapped_column(Integer, nullable=False)
    roadmap_completion_pct: Mapped[int] = mapped_column(Integer, nullable=False)
    assessment_avg_pct: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    projects_completed: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    skills_verified: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="progress_records")


class ActivityLog(Base):
    __tablename__ = "activity_logs"
    __table_args__ = (Index("idx_activity_logs_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    action_type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="activity_logs")


class CareerAssessment(Base):
    __tablename__ = "career_assessments"
    __table_args__ = (
        CheckConstraint("weekly_hours >= 1 AND weekly_hours <= 168", name="ck_career_assessments_weekly_hours"),
        CheckConstraint("timeline_weeks >= 1 AND timeline_weeks <= 104", name="ck_career_assessments_timeline_weeks"),
        Index("idx_career_assessments_user_id", "user_id", "created_at"),
        Index("idx_career_assessments_auth_user_id", "auth_user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    responses: Mapped[Dict[str, Any]] = mapped_column(
        JSON_TYPE, nullable=False, default=dict, server_default=text("'{}'")
    )
    result_summary: Mapped[Dict[str, Any]] = mapped_column(
        JSON_TYPE, nullable=False, default=dict, server_default=text("'{}'")
    )
    target_roles: Mapped[List[str]] = mapped_column(
        JSON_TYPE, nullable=False, default=list, server_default=text("'[]'")
    )
    weekly_hours: Mapped[int] = mapped_column(Integer, nullable=False, server_default="12")
    timeline_weeks: Mapped[int] = mapped_column(Integer, nullable=False, server_default="6")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="career_assessments")
    roadmaps: Mapped[List["CareerRoadmap"]] = relationship(back_populates="assessment")


class CareerRoadmap(Base):
    __tablename__ = "career_roadmaps"
    __table_args__ = (
        CheckConstraint(
            "source IN ('diagnosis', 'customization', 'mentor', 'adaptive')",
            name="ck_career_roadmaps_source",
        ),
        Index("idx_career_roadmaps_user_id", "user_id", "created_at"),
        Index("idx_career_roadmaps_auth_user_id", "auth_user_id", "created_at"),
        Index("idx_career_roadmaps_parent_id", "parent_roadmap_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    assessment_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("career_assessments.id", ondelete="SET NULL"), nullable=True
    )
    parent_roadmap_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("career_roadmaps.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    target_roles: Mapped[List[str]] = mapped_column(
        JSON_TYPE, nullable=False, default=list, server_default=text("'[]'")
    )
    analysis: Mapped[Dict[str, Any]] = mapped_column(JSON_TYPE, nullable=False)
    source: Mapped[str] = mapped_column(Text, nullable=False, server_default="diagnosis")
    change_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    adaptation_reason: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON_TYPE, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="career_roadmaps")
    assessment: Mapped[Optional["CareerAssessment"]] = relationship(back_populates="roadmaps")
    parent_roadmap: Mapped[Optional["CareerRoadmap"]] = relationship(
        remote_side="CareerRoadmap.id", back_populates="child_roadmaps"
    )
    child_roadmaps: Mapped[List["CareerRoadmap"]] = relationship(back_populates="parent_roadmap")
    milestones: Mapped[List["RoadmapMilestone"]] = relationship(
        back_populates="roadmap", cascade="all, delete-orphan"
    )


class RoadmapMilestone(Base):
    __tablename__ = "roadmap_milestones"
    __table_args__ = (
        UniqueConstraint("roadmap_id", "milestone_key", name="uq_roadmap_milestone_key"),
        CheckConstraint(
            "milestone_type IN ('week', 'task', 'project_milestone')",
            name="ck_roadmap_milestones_type",
        ),
        CheckConstraint(
            "status IN ('not_started', 'in_progress', 'completed')",
            name="ck_roadmap_milestones_status",
        ),
        Index("idx_roadmap_milestones_roadmap_id", "roadmap_id", "week_number"),
        Index("idx_roadmap_milestones_auth_user_id", "auth_user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    roadmap_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("career_roadmaps.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    week_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    milestone_key: Mapped[str] = mapped_column(Text, nullable=False)
    milestone_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="task")
    title: Mapped[str] = mapped_column(Text, nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    category: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    estimated_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="not_started")
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    roadmap: Mapped["CareerRoadmap"] = relationship(back_populates="milestones")
    user: Mapped["User"] = relationship(back_populates="roadmap_milestones")


class SkillEvidenceEvent(Base):
    """Immutable append-only skill evidence ledger populated by FastAPI after grading."""

    __tablename__ = "skill_evidence_events"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "source_type",
            "source_id",
            "skill_key",
            name="uq_skill_evidence_user_source_skill",
        ),
        CheckConstraint(
            "source_type IN ('assessment', 'interview')",
            name="ck_skill_evidence_source_type",
        ),
        CheckConstraint(
            "difficulty IN ('Beginner', 'Intermediate', 'Advanced')",
            name="ck_skill_evidence_difficulty",
        ),
        CheckConstraint(
            "raw_score >= 0 AND raw_score <= 100",
            name="ck_skill_evidence_raw_score",
        ),
        CheckConstraint(
            "normalized_score >= 0 AND normalized_score <= 100",
            name="ck_skill_evidence_normalized_score",
        ),
        CheckConstraint(
            "evidence_weight > 0 AND evidence_weight <= 2.0",
            name="ck_skill_evidence_weight",
        ),
        Index("idx_skill_evidence_user_skill_created", "user_id", "skill_key", "created_at"),
        Index("idx_skill_evidence_auth_user_id", "auth_user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    skill_key: Mapped[str] = mapped_column(Text, nullable=False)
    skill_name: Mapped[str] = mapped_column(Text, nullable=False)
    source_type: Mapped[str] = mapped_column(Text, nullable=False)
    source_id: Mapped[int] = mapped_column(Integer, nullable=False)
    difficulty: Mapped[str] = mapped_column(Text, nullable=False, server_default="Intermediate")
    raw_score: Mapped[int] = mapped_column(Integer, nullable=False)
    normalized_score: Mapped[int] = mapped_column(Integer, nullable=False)
    evidence_weight: Mapped[float] = mapped_column(Float, nullable=False)
    sub_metrics: Mapped[Dict[str, Any]] = mapped_column(
        JSON_TYPE, nullable=False, default=dict, server_default=text("'{}'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="skill_evidence_events")


class RoadmapAdaptation(Base):
    """Proposed, applied, dismissed, or superseded adaptive roadmap recommendations."""

    __tablename__ = "roadmap_adaptations"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "base_roadmap_id",
            "trigger_signature",
            name="uq_roadmap_adaptation_user_base_sig",
        ),
        CheckConstraint(
            "status IN ('pending', 'applied', 'dismissed', 'superseded')",
            name="ck_roadmap_adaptations_status",
        ),
        CheckConstraint(
            "trigger_type IN ('add_practice', 'advance_topic', 'add_revision', 'deprioritize', 'repace', 'mixed')",
            name="ck_roadmap_adaptations_trigger_type",
        ),
        Index("idx_roadmap_adaptations_user_status_created", "user_id", "status", "created_at"),
        Index("idx_roadmap_adaptations_auth_user_id", "auth_user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    auth_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    base_roadmap_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("career_roadmaps.id", ondelete="CASCADE"), nullable=False
    )
    result_roadmap_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("career_roadmaps.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    trigger_type: Mapped[str] = mapped_column(Text, nullable=False)
    trigger_signature: Mapped[str] = mapped_column(Text, nullable=False)
    trigger_event_ids: Mapped[List[int]] = mapped_column(
        JSON_TYPE, nullable=False, default=list, server_default=text("'[]'")
    )
    proposal: Mapped[Dict[str, Any]] = mapped_column(
        JSON_TYPE, nullable=False, default=dict, server_default=text("'{}'")
    )
    used_llm: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="roadmap_adaptations")
    base_roadmap: Mapped["CareerRoadmap"] = relationship(foreign_keys=[base_roadmap_id])
    result_roadmap: Mapped[Optional["CareerRoadmap"]] = relationship(
        foreign_keys=[result_roadmap_id]
    )
