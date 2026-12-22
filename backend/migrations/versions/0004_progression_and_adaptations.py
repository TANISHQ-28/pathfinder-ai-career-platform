"""Add career_roadmaps lineage columns, adaptive source, and roadmap_adaptations table.

Revision ID: 0004_progression_and_adaptations
Revises: 0003_skill_evidence_events
Create Date: 2026-12-22

IMPORTANT:
- Additive Phase 2.2A migration only; does not modify existing roadmap or milestone rows.
- Dependency note: `0003_skill_evidence_events` is NOT yet applied on live Supabase;
  live deployment must run `0003 -> 0004` sequentially via `alembic upgrade head`.
- On PostgreSQL (Supabase), `roadmap_adaptations` is strictly SELECT-only for
  `authenticated` clients (RLS own-row only). Writes and state transitions happen
  exclusively through the FastAPI backend so clients cannot forge proposals or status.
- On SQLite, `batch_alter_table` handles `career_roadmaps` alterations cleanly.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_progression_and_adaptations"
down_revision: Union[str, None] = "0003_skill_evidence_events"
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
    json_default_arr = sa.text("'[]'::jsonb") if is_pg else sa.text("'[]'")

    # 1. Extend career_roadmaps with lineage columns and 'adaptive' source
    if is_pg:
        op.add_column(
            "career_roadmaps",
            sa.Column("parent_roadmap_id", sa.Integer(), nullable=True),
        )
        op.add_column(
            "career_roadmaps",
            sa.Column("adaptation_reason", _json_type(), nullable=True),
        )
        op.create_foreign_key(
            "fk_career_roadmaps_parent_roadmap_id",
            "career_roadmaps",
            "career_roadmaps",
            ["parent_roadmap_id"],
            ["id"],
            ondelete="SET NULL",
        )
        op.create_index(
            "idx_career_roadmaps_parent_id",
            "career_roadmaps",
            ["parent_roadmap_id"],
            unique=False,
        )
        op.drop_constraint("ck_career_roadmaps_source", "career_roadmaps", type_="check")
        op.create_check_constraint(
            "ck_career_roadmaps_source",
            "career_roadmaps",
            "source IN ('diagnosis', 'customization', 'mentor', 'adaptive')",
        )
    else:
        with op.batch_alter_table("career_roadmaps", recreate="always") as batch_op:
            batch_op.add_column(sa.Column("parent_roadmap_id", sa.Integer(), nullable=True))
            batch_op.add_column(sa.Column("adaptation_reason", _json_type(), nullable=True))
            batch_op.create_foreign_key(
                "fk_career_roadmaps_parent_roadmap_id",
                "career_roadmaps",
                ["parent_roadmap_id"],
                ["id"],
                ondelete="SET NULL",
            )
            batch_op.create_index(
                "idx_career_roadmaps_parent_id",
                ["parent_roadmap_id"],
                unique=False,
            )
            batch_op.drop_constraint("ck_career_roadmaps_source", type_="check")
            batch_op.create_check_constraint(
                "ck_career_roadmaps_source",
                "source IN ('diagnosis', 'customization', 'mentor', 'adaptive')",
            )

    # 2. Create roadmap_adaptations proposal & audit table
    op.create_table(
        "roadmap_adaptations",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("auth_user_id", _uuid_type(), nullable=is_pg is False),
        sa.Column("base_roadmap_id", sa.Integer(), nullable=False),
        sa.Column("result_roadmap_id", sa.Integer(), nullable=True),
        sa.Column(
            "status",
            sa.Text(),
            server_default="pending",
            nullable=False,
        ),
        sa.Column("trigger_type", sa.Text(), nullable=False),
        sa.Column("trigger_signature", sa.Text(), nullable=False),
        sa.Column(
            "trigger_event_ids",
            _json_type(),
            server_default=json_default_arr,
            nullable=False,
        ),
        sa.Column(
            "proposal",
            _json_type(),
            server_default=json_default_obj,
            nullable=False,
        ),
        sa.Column(
            "used_llm",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('pending', 'applied', 'dismissed', 'superseded')",
            name="ck_roadmap_adaptations_status",
        ),
        sa.CheckConstraint(
            "trigger_type IN ('add_practice', 'advance_topic', 'add_revision', 'deprioritize', 'repace', 'mixed')",
            name="ck_roadmap_adaptations_trigger_type",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["base_roadmap_id"], ["career_roadmaps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["result_roadmap_id"], ["career_roadmaps.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "base_roadmap_id",
            "trigger_signature",
            name="uq_roadmap_adaptation_user_base_sig",
        ),
    )
    op.create_index(
        "idx_roadmap_adaptations_user_status_created",
        "roadmap_adaptations",
        ["user_id", "status", "created_at"],
        unique=False,
    )
    op.create_index(
        "idx_roadmap_adaptations_auth_user_id",
        "roadmap_adaptations",
        ["auth_user_id", "created_at"],
        unique=False,
    )

    if not is_pg:
        return

    # 3. Link auth_user_id to Supabase auth.users when present
    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'auth' AND table_name = 'users'
          ) THEN
            ALTER TABLE public.roadmap_adaptations
              ADD CONSTRAINT fk_roadmap_adaptations_auth_user_id
              FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
          END IF;
        END $$;
        """
    )

    # 4. Enable RLS and lock down client privileges (SELECT-only via PostgREST)
    op.execute(
        """
        ALTER TABLE public.roadmap_adaptations ENABLE ROW LEVEL SECURITY;

        REVOKE ALL ON TABLE public.roadmap_adaptations FROM PUBLIC, anon, authenticated;
        GRANT SELECT ON TABLE public.roadmap_adaptations TO authenticated;

        DROP POLICY IF EXISTS roadmap_adaptations_select_own ON public.roadmap_adaptations;
        CREATE POLICY roadmap_adaptations_select_own ON public.roadmap_adaptations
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
            DROP POLICY IF EXISTS roadmap_adaptations_select_own ON public.roadmap_adaptations;
            ALTER TABLE public.roadmap_adaptations DISABLE ROW LEVEL SECURITY;
            ALTER TABLE public.roadmap_adaptations DROP CONSTRAINT IF EXISTS fk_roadmap_adaptations_auth_user_id;
            """
        )

    op.drop_index("idx_roadmap_adaptations_auth_user_id", table_name="roadmap_adaptations")
    op.drop_index(
        "idx_roadmap_adaptations_user_status_created", table_name="roadmap_adaptations"
    )
    op.drop_table("roadmap_adaptations")

    if is_pg:
        op.drop_constraint("ck_career_roadmaps_source", "career_roadmaps", type_="check")
        op.create_check_constraint(
            "ck_career_roadmaps_source",
            "career_roadmaps",
            "source IN ('diagnosis', 'customization', 'mentor')",
        )
        op.drop_index("idx_career_roadmaps_parent_id", table_name="career_roadmaps")
        op.drop_constraint(
            "fk_career_roadmaps_parent_roadmap_id", "career_roadmaps", type_="foreignkey"
        )
        op.drop_column("career_roadmaps", "adaptation_reason")
        op.drop_column("career_roadmaps", "parent_roadmap_id")
    else:
        with op.batch_alter_table("career_roadmaps", recreate="always") as batch_op:
            batch_op.drop_constraint("ck_career_roadmaps_source", type_="check")
            batch_op.create_check_constraint(
                "ck_career_roadmaps_source",
                "source IN ('diagnosis', 'customization', 'mentor')",
            )
            batch_op.drop_index("idx_career_roadmaps_parent_id")
            batch_op.drop_constraint("fk_career_roadmaps_parent_roadmap_id", type_="foreignkey")
            batch_op.drop_column("adaptation_reason")
            batch_op.drop_column("parent_roadmap_id")
