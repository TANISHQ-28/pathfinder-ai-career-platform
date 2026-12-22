"""Add immutable skill_evidence_events ledger table with RLS and client write lock.

Revision ID: 0003_skill_evidence_events
Revises: 0002_supabase_auth_history_rls
Create Date: 2026-12-22

IMPORTANT:
- Additive Phase 2.1 migration only; does not modify existing tables or data.
- On PostgreSQL (Supabase), `skill_evidence_events` is strictly read-only for
  `authenticated` clients (SELECT own rows only via RLS). Inserts happen only
  through the FastAPI backend after grading so clients cannot forge evidence.
- On SQLite (local pytest fixtures), portable table definitions apply cleanly.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_skill_evidence_events"
down_revision: Union[str, None] = "0002_supabase_auth_history_rls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _is_postgres() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _json_type():
    return sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def _uuid_type():
    return sa.Uuid(as_uuid=True)


def upgrade() -> None:
    is_pg = _is_postgres()
    json_default_obj = sa.text("'{}'::jsonb") if is_pg else sa.text("'{}'")

    op.create_table(
        "skill_evidence_events",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("auth_user_id", _uuid_type(), nullable=is_pg is False),
        sa.Column("skill_key", sa.Text(), nullable=False),
        sa.Column("skill_name", sa.Text(), nullable=False),
        sa.Column("source_type", sa.Text(), nullable=False),
        sa.Column("source_id", sa.Integer(), nullable=False),
        sa.Column(
            "difficulty",
            sa.Text(),
            server_default="Intermediate",
            nullable=False,
        ),
        sa.Column("raw_score", sa.Integer(), nullable=False),
        sa.Column("normalized_score", sa.Integer(), nullable=False),
        sa.Column("evidence_weight", sa.Float(), nullable=False),
        sa.Column(
            "sub_metrics",
            _json_type(),
            server_default=json_default_obj,
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source_type IN ('assessment', 'interview')",
            name="ck_skill_evidence_source_type",
        ),
        sa.CheckConstraint(
            "difficulty IN ('Beginner', 'Intermediate', 'Advanced')",
            name="ck_skill_evidence_difficulty",
        ),
        sa.CheckConstraint(
            "raw_score >= 0 AND raw_score <= 100",
            name="ck_skill_evidence_raw_score",
        ),
        sa.CheckConstraint(
            "normalized_score >= 0 AND normalized_score <= 100",
            name="ck_skill_evidence_normalized_score",
        ),
        sa.CheckConstraint(
            "evidence_weight > 0 AND evidence_weight <= 2.0",
            name="ck_skill_evidence_weight",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "source_type",
            "source_id",
            "skill_key",
            name="uq_skill_evidence_user_source_skill",
        ),
    )
    op.create_index(
        "idx_skill_evidence_user_skill_created",
        "skill_evidence_events",
        ["user_id", "skill_key", "created_at"],
        unique=False,
    )
    op.create_index(
        "idx_skill_evidence_auth_user_id",
        "skill_evidence_events",
        ["auth_user_id", "created_at"],
        unique=False,
    )

    if not is_pg:
        return

    # Link auth_user_id to Supabase auth.users when present
    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'auth' AND table_name = 'users'
          ) THEN
            ALTER TABLE public.skill_evidence_events
              ADD CONSTRAINT fk_skill_evidence_events_auth_user_id
              FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
          END IF;
        END $$;
        """
    )

    # Enable RLS and lock down client privileges (append-only via FastAPI backend only)
    op.execute(
        """
        ALTER TABLE public.skill_evidence_events ENABLE ROW LEVEL SECURITY;

        REVOKE ALL ON TABLE public.skill_evidence_events FROM PUBLIC, anon, authenticated;
        GRANT SELECT ON TABLE public.skill_evidence_events TO authenticated;

        DROP POLICY IF EXISTS skill_evidence_events_select_own ON public.skill_evidence_events;
        CREATE POLICY skill_evidence_events_select_own ON public.skill_evidence_events
          FOR SELECT TO authenticated
          USING (
            auth_user_id = (SELECT auth.uid())
            AND user_id = (SELECT private.current_app_user_id())
          );
        """
    )


def downgrade() -> None:
    is_pg = _is_postgres()

    if is_pg:
        op.execute(
            """
            DROP POLICY IF EXISTS skill_evidence_events_select_own ON public.skill_evidence_events;
            ALTER TABLE public.skill_evidence_events DISABLE ROW LEVEL SECURITY;
            ALTER TABLE public.skill_evidence_events DROP CONSTRAINT IF EXISTS fk_skill_evidence_events_auth_user_id;
            """
        )

    op.drop_index("idx_skill_evidence_auth_user_id", table_name="skill_evidence_events")
    op.drop_index("idx_skill_evidence_user_skill_created", table_name="skill_evidence_events")
    op.drop_table("skill_evidence_events")
