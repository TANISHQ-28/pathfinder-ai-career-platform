"""Baseline schema matching all 12 existing Pathfinder AI PostgreSQL tables.

For databases restored via `pg_dump` / `pg_restore` from Cloud SQL, run:
    alembic stamp head
For brand-new empty Supabase PostgreSQL databases, run:
    alembic upgrade head

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-21
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("uid", sa.Text(), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("full_name", sa.Text(), nullable=False),
        sa.Column("auth_provider", sa.Text(), server_default="email", nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
        sa.UniqueConstraint("uid"),
    )

    op.create_table(
        "sessions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("idx_sessions_user_id", "sessions", ["user_id"], unique=False)

    op.create_table(
        "career_profiles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), server_default="College Student", nullable=False),
        sa.Column("status_detail", sa.Text(), server_default="", nullable=False),
        sa.Column("recent_activities_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("recent_work_summary", sa.Text(), server_default="", nullable=False),
        sa.Column("primary_struggle", sa.Text(), server_default="", nullable=False),
        sa.Column("struggle_detail", sa.Text(), server_default="", nullable=False),
        sa.Column("target_roles_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("experience_horizon", sa.Text(), server_default="Internship / Co-op", nullable=False),
        sa.Column("weekly_hours", sa.Integer(), server_default="12", nullable=False),
        sa.Column("timeline_weeks", sa.Integer(), server_default="6", nullable=False),
        sa.Column("uploaded_resume_json", sa.Text(), nullable=True),
        sa.Column("education", sa.Text(), server_default="", nullable=False),
        sa.Column("academic_year_or_exp", sa.Text(), server_default="", nullable=False),
        sa.Column("career_interests_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("achievements_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("primary_career_role", sa.Text(), server_default="", nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )

    op.create_table(
        "career_analyses",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("analysis_json", sa.Text(), nullable=False),
        sa.Column("completed_ids_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("milestone_statuses_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("last_update_banner_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )

    op.create_table(
        "mentor_messages",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("client_id", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("persona", sa.Text(), nullable=True),
        sa.Column("is_voice", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("roadmap_updated_json", sa.Text(), nullable=True),
        sa.Column("suggested_roadmap_change_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_mentor_messages_user_id", "mentor_messages", ["user_id"], unique=False)

    op.create_table(
        "career_roles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("essential_skills_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("recommended_tech_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("is_custom", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index("idx_career_roles_created_by", "career_roles", ["created_by_user_id"], unique=False)

    op.create_table(
        "user_skills",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("skill_name", sa.Text(), nullable=False),
        sa.Column("skill_key", sa.Text(), nullable=False),
        sa.Column("self_reported_level", sa.Integer(), server_default="40", nullable=False),
        sa.Column("verified_score", sa.Integer(), nullable=True),
        sa.Column("verification_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("source", sa.Text(), server_default="self", nullable=False),
        sa.Column("last_assessed_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "skill_key", name="idx_user_skills_user_key"),
    )
    op.create_index("idx_user_skills_user_id", "user_skills", ["user_id"], unique=False)

    op.create_table(
        "assessment_attempts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("topic", sa.Text(), nullable=False),
        sa.Column("target_role", sa.Text(), nullable=False),
        sa.Column("difficulty", sa.Text(), nullable=False),
        sa.Column("questions_json", sa.Text(), nullable=False),
        sa.Column("answers_json", sa.Text(), nullable=True),
        sa.Column("score_pct", sa.Integer(), nullable=True),
        sa.Column("correct_count", sa.Integer(), nullable=True),
        sa.Column("total_questions", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), server_default="in_progress", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_assessment_attempts_user_id", "assessment_attempts", ["user_id"], unique=False)

    op.create_table(
        "interview_sessions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("target_role", sa.Text(), nullable=False),
        sa.Column("focus", sa.Text(), nullable=False),
        sa.Column("difficulty", sa.Text(), nullable=False),
        sa.Column("questions_json", sa.Text(), nullable=False),
        sa.Column("evaluations_json", sa.Text(), nullable=True),
        sa.Column("overall_score", sa.Integer(), nullable=True),
        sa.Column("recommendations_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("status", sa.Text(), server_default="in_progress", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_interview_sessions_user_id", "interview_sessions", ["user_id"], unique=False)

    op.create_table(
        "user_projects",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("project_key", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("problem_solved", sa.Text(), nullable=False),
        sa.Column("difficulty", sa.Text(), server_default="Intermediate", nullable=False),
        sa.Column("estimated_time", sa.Text(), server_default="2 weeks", nullable=False),
        sa.Column("skills_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("deliverables_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("checklist_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("checked_steps_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("extensions_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("status", sa.Text(), server_default="not_started", nullable=False),
        sa.Column("resume_bullet", sa.Text(), server_default="", nullable=False),
        sa.Column("source", sa.Text(), server_default="recommended", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "project_key", name="idx_user_projects_user_key"),
    )
    op.create_index("idx_user_projects_user_id", "user_projects", ["user_id"], unique=False)

    op.create_table(
        "progress_records",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("readiness_score", sa.Integer(), nullable=False),
        sa.Column("roadmap_completion_pct", sa.Integer(), nullable=False),
        sa.Column("assessment_avg_pct", sa.Integer(), nullable=True),
        sa.Column("projects_completed", sa.Integer(), server_default="0", nullable=False),
        sa.Column("skills_verified", sa.Integer(), server_default="0", nullable=False),
        sa.Column("recorded_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_progress_records_user_id", "progress_records", ["user_id"], unique=False)

    op.create_table(
        "activity_logs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("action_type", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("detail", sa.Text(), server_default="", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_activity_logs_user_id", "activity_logs", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index("idx_activity_logs_user_id", table_name="activity_logs")
    op.drop_table("activity_logs")
    op.drop_index("idx_progress_records_user_id", table_name="progress_records")
    op.drop_table("progress_records")
    op.drop_index("idx_user_projects_user_id", table_name="user_projects")
    op.drop_table("user_projects")
    op.drop_index("idx_interview_sessions_user_id", table_name="interview_sessions")
    op.drop_table("interview_sessions")
    op.drop_index("idx_assessment_attempts_user_id", table_name="assessment_attempts")
    op.drop_table("assessment_attempts")
    op.drop_index("idx_user_skills_user_id", table_name="user_skills")
    op.drop_table("user_skills")
    op.drop_index("idx_career_roles_created_by", table_name="career_roles")
    op.drop_table("career_roles")
    op.drop_index("idx_mentor_messages_user_id", table_name="mentor_messages")
    op.drop_table("mentor_messages")
    op.drop_table("career_analyses")
    op.drop_table("career_profiles")
    op.drop_index("idx_sessions_user_id", table_name="sessions")
    op.drop_table("sessions")
    op.drop_table("users")
