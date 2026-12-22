"""Add Supabase Auth user link, normalized history/milestone tables, private schema helper, and RLS.

Revision ID: 0002_supabase_auth_history_rls
Revises: 0001_initial_schema
Create Date: 2026-12-21

IMPORTANT:
- Alembic is the single source of truth for schema migrations.
- PostgreSQL-specific DDL (auth.users FK, non-exposed `private` schema, SECURITY DEFINER helper,
  triggers, RLS policies, column/table GRANT & REVOKE) runs strictly when dialect == 'postgresql'.
- On SQLite (local pytest fixtures), portable table/column definitions still apply cleanly.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_supabase_auth_history_rls"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OWNER_TABLES_VIA_USER_ID = (
    "career_profiles",
    "career_analyses",
    "mentor_messages",
    "user_skills",
    "assessment_attempts",
    "interview_sessions",
    "user_projects",
    "progress_records",
    "activity_logs",
)

ALL_PUBLIC_TABLES = (
    "users",
    "sessions",
    *OWNER_TABLES_VIA_USER_ID,
    "career_roles",
    "career_assessments",
    "career_roadmaps",
    "roadmap_milestones",
)


def _is_postgres() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _json_type():
    return sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def _uuid_type():
    return sa.Uuid(as_uuid=True)


def upgrade() -> None:
    is_pg = _is_postgres()

    # 1. Add auth_user_id to public.users
    op.add_column("users", sa.Column("auth_user_id", _uuid_type(), nullable=True))
    op.create_unique_constraint("uq_users_auth_user_id", "users", ["auth_user_id"])
    op.create_index("idx_users_auth_user_id", "users", ["auth_user_id"], unique=False)

    if is_pg:
        op.execute(
            """
            DO $$
            BEGIN
              IF EXISTS (
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = 'auth' AND table_name = 'users'
              ) THEN
                ALTER TABLE public.users
                  ADD CONSTRAINT fk_users_auth_user_id
                  FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
              END IF;
            END $$;
            """
        )

    # 2. Create normalized history & milestone tables
    json_default_obj = sa.text("'{}'::jsonb") if is_pg else sa.text("'{}'")
    json_default_arr = sa.text("'[]'::jsonb") if is_pg else sa.text("'[]'")

    op.create_table(
        "career_assessments",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("auth_user_id", _uuid_type(), nullable=is_pg is False),
        sa.Column("responses", _json_type(), server_default=json_default_obj, nullable=False),
        sa.Column("result_summary", _json_type(), server_default=json_default_obj, nullable=False),
        sa.Column("target_roles", _json_type(), server_default=json_default_arr, nullable=False),
        sa.Column("weekly_hours", sa.Integer(), server_default="12", nullable=False),
        sa.Column("timeline_weeks", sa.Integer(), server_default="6", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "weekly_hours >= 1 AND weekly_hours <= 168",
            name="ck_career_assessments_weekly_hours",
        ),
        sa.CheckConstraint(
            "timeline_weeks >= 1 AND timeline_weeks <= 104",
            name="ck_career_assessments_timeline_weeks",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_career_assessments_user_id",
        "career_assessments",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "idx_career_assessments_auth_user_id",
        "career_assessments",
        ["auth_user_id", "created_at"],
        unique=False,
    )

    op.create_table(
        "career_roadmaps",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("auth_user_id", _uuid_type(), nullable=is_pg is False),
        sa.Column("assessment_id", sa.Integer(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("target_roles", _json_type(), server_default=json_default_arr, nullable=False),
        sa.Column("analysis", _json_type(), nullable=False),
        sa.Column("source", sa.Text(), server_default="diagnosis", nullable=False),
        sa.Column("change_summary", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source IN ('diagnosis', 'customization', 'mentor')",
            name="ck_career_roadmaps_source",
        ),
        sa.ForeignKeyConstraint(["assessment_id"], ["career_assessments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_career_roadmaps_user_id",
        "career_roadmaps",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "idx_career_roadmaps_auth_user_id",
        "career_roadmaps",
        ["auth_user_id", "created_at"],
        unique=False,
    )
    if is_pg:
        op.execute(
            """
            CREATE UNIQUE INDEX idx_career_roadmaps_single_active
              ON public.career_roadmaps(user_id)
              WHERE is_active = TRUE;
            """
        )

    op.create_table(
        "roadmap_milestones",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("roadmap_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("auth_user_id", _uuid_type(), nullable=is_pg is False),
        sa.Column("week_number", sa.Integer(), nullable=True),
        sa.Column("milestone_key", sa.Text(), nullable=False),
        sa.Column("milestone_type", sa.Text(), server_default="task", nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("detail", sa.Text(), server_default="", nullable=False),
        sa.Column("category", sa.Text(), nullable=True),
        sa.Column("estimated_hours", sa.Integer(), nullable=True),
        sa.Column("status", sa.Text(), server_default="not_started", nullable=False),
        sa.Column("is_completed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "milestone_type IN ('week', 'task', 'project_milestone')",
            name="ck_roadmap_milestones_type",
        ),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'completed')",
            name="ck_roadmap_milestones_status",
        ),
        sa.ForeignKeyConstraint(["roadmap_id"], ["career_roadmaps.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("roadmap_id", "milestone_key", name="uq_roadmap_milestone_key"),
    )
    op.create_index(
        "idx_roadmap_milestones_roadmap_id",
        "roadmap_milestones",
        ["roadmap_id", "week_number"],
        unique=False,
    )
    op.create_index(
        "idx_roadmap_milestones_auth_user_id",
        "roadmap_milestones",
        ["auth_user_id"],
        unique=False,
    )

    if not is_pg:
        return

    # 3. Supabase auth.users foreign keys on the 3 new tables
    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'auth' AND table_name = 'users'
          ) THEN
            ALTER TABLE public.career_assessments
              ADD CONSTRAINT fk_career_assessments_auth_user_id
              FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
            ALTER TABLE public.career_roadmaps
              ADD CONSTRAINT fk_career_roadmaps_auth_user_id
              FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
            ALTER TABLE public.roadmap_milestones
              ADD CONSTRAINT fk_roadmap_milestones_auth_user_id
              FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
          END IF;
        END $$;
        """
    )

    # 4. Non-exposed `private` schema for SECURITY DEFINER helpers & triggers
    op.execute(
        """
        CREATE SCHEMA IF NOT EXISTS private;
        REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
        GRANT USAGE ON SCHEMA private TO authenticated;

        CREATE OR REPLACE FUNCTION private.current_app_user_id()
        RETURNS INTEGER
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          SELECT id
          FROM public.users
          WHERE auth_user_id = (SELECT auth.uid())
          LIMIT 1;
        $$;

        REVOKE ALL ON FUNCTION private.current_app_user_id() FROM PUBLIC, anon;
        GRANT EXECUTE ON FUNCTION private.current_app_user_id() TO authenticated;

        CREATE OR REPLACE FUNCTION private.set_updated_at()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SET search_path = pg_temp
        AS $$
        BEGIN
          NEW.updated_at = NOW();
          RETURN NEW;
        END;
        $$;

        REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

        -- Auto-provision public.users + default career_profiles on Supabase Auth signup.
        -- Never blindly links existing unverified email rows (prevents email hijacking).
        CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
        DECLARE
          v_full_name TEXT;
          v_app_user_id INTEGER;
          v_provider TEXT;
        BEGIN
          v_full_name := COALESCE(
            NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
            NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
            NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
            'Student'
          );
          v_provider := COALESCE(NULLIF(NEW.raw_app_meta_data ->> 'provider', ''), 'email');

          INSERT INTO public.users (uid, auth_user_id, email, full_name, auth_provider, password_hash)
          VALUES (
            'supabase:' || NEW.id::text,
            NEW.id,
            LOWER(COALESCE(NEW.email, '')),
            v_full_name,
            v_provider,
            NULL
          )
          ON CONFLICT (auth_user_id) DO NOTHING
          RETURNING id INTO v_app_user_id;

          IF v_app_user_id IS NOT NULL THEN
            INSERT INTO public.career_profiles (user_id)
            VALUES (v_app_user_id)
            ON CONFLICT (user_id) DO NOTHING;
          END IF;

          RETURN NEW;
        END;
        $$;

        REVOKE ALL ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

        DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
        CREATE TRIGGER on_auth_user_created
          AFTER INSERT ON auth.users
          FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();

        DROP TRIGGER IF EXISTS trg_career_roadmaps_updated_at ON public.career_roadmaps;
        CREATE TRIGGER trg_career_roadmaps_updated_at
          BEFORE UPDATE ON public.career_roadmaps
          FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

        DROP TRIGGER IF EXISTS trg_roadmap_milestones_updated_at ON public.roadmap_milestones;
        CREATE TRIGGER trg_roadmap_milestones_updated_at
          BEFORE UPDATE ON public.roadmap_milestones
          FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
        """
    )

    # 5. Enable Row Level Security (RLS) on ALL 15 tables in public
    for table in ALL_PUBLIC_TABLES:
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY;')

    # 6. Strict table-level & column-level privileges (Data API hardening)
    op.execute(
        """
        -- Deny all Data API access to anon across all private app tables
        REVOKE ALL ON TABLE public.sessions FROM PUBLIC, anon, authenticated;
        REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
        GRANT SELECT (id, uid, auth_user_id, email, full_name, auth_provider, created_at, updated_at)
          ON TABLE public.users TO authenticated;
        GRANT UPDATE (full_name, updated_at) ON TABLE public.users TO authenticated;

        -- Explicit grants for the 3 new tables (protected by strict RLS below)
        REVOKE ALL ON TABLE public.career_assessments FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.career_roadmaps FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.roadmap_milestones FROM PUBLIC, anon;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.career_assessments TO authenticated;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.career_roadmaps TO authenticated;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.roadmap_milestones TO authenticated;
        GRANT USAGE, SELECT ON SEQUENCE public.career_assessments_id_seq TO authenticated;
        GRANT USAGE, SELECT ON SEQUENCE public.career_roadmaps_id_seq TO authenticated;
        GRANT USAGE, SELECT ON SEQUENCE public.roadmap_milestones_id_seq TO authenticated;

        -- Revoke anon on existing user tables & ensure authenticated has explicit privileges
        REVOKE ALL ON TABLE public.career_profiles FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.career_analyses FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.mentor_messages FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.career_roles FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.user_skills FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.assessment_attempts FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.interview_sessions FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.user_projects FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.progress_records FROM PUBLIC, anon;
        REVOKE ALL ON TABLE public.activity_logs FROM PUBLIC, anon;

        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
          public.career_profiles,
          public.career_analyses,
          public.mentor_messages,
          public.career_roles,
          public.user_skills,
          public.assessment_attempts,
          public.interview_sessions,
          public.user_projects,
          public.progress_records,
          public.activity_logs
        TO authenticated;

        GRANT USAGE, SELECT ON SEQUENCE
          public.career_profiles_id_seq,
          public.career_analyses_id_seq,
          public.mentor_messages_id_seq,
          public.career_roles_id_seq,
          public.user_skills_id_seq,
          public.assessment_attempts_id_seq,
          public.interview_sessions_id_seq,
          public.user_projects_id_seq,
          public.progress_records_id_seq,
          public.activity_logs_id_seq
        TO authenticated;
        """
    )

    # 7. RLS policies (TO authenticated, (SELECT auth.uid()), USING + WITH CHECK)
    op.execute(
        """
        -- users: read/update only own row (no INSERT/DELETE via client Data API)
        DROP POLICY IF EXISTS users_select_own ON public.users;
        CREATE POLICY users_select_own ON public.users
          FOR SELECT TO authenticated
          USING (auth_user_id = (SELECT auth.uid()));

        DROP POLICY IF EXISTS users_update_own ON public.users;
        CREATE POLICY users_update_own ON public.users
          FOR UPDATE TO authenticated
          USING (auth_user_id = (SELECT auth.uid()))
          WITH CHECK (auth_user_id = (SELECT auth.uid()));

        -- sessions: intentionally NO policies (deny-all to anon & authenticated)

        -- career_roles: shared catalog read-only; custom roles strictly owner-only
        DROP POLICY IF EXISTS career_roles_select_catalog_or_own ON public.career_roles;
        CREATE POLICY career_roles_select_catalog_or_own ON public.career_roles
          FOR SELECT TO authenticated
          USING (
            created_by_user_id IS NULL
            OR created_by_user_id = (SELECT private.current_app_user_id())
          );

        DROP POLICY IF EXISTS career_roles_insert_own ON public.career_roles;
        CREATE POLICY career_roles_insert_own ON public.career_roles
          FOR INSERT TO authenticated
          WITH CHECK (
            is_custom = TRUE
            AND created_by_user_id = (SELECT private.current_app_user_id())
          );

        DROP POLICY IF EXISTS career_roles_update_own ON public.career_roles;
        CREATE POLICY career_roles_update_own ON public.career_roles
          FOR UPDATE TO authenticated
          USING (is_custom = TRUE AND created_by_user_id = (SELECT private.current_app_user_id()))
          WITH CHECK (is_custom = TRUE AND created_by_user_id = (SELECT private.current_app_user_id()));

        DROP POLICY IF EXISTS career_roles_delete_own ON public.career_roles;
        CREATE POLICY career_roles_delete_own ON public.career_roles
          FOR DELETE TO authenticated
          USING (is_custom = TRUE AND created_by_user_id = (SELECT private.current_app_user_id()));
        """
    )

    for table in OWNER_TABLES_VIA_USER_ID:
        policy = f"{table}_own_all"
        op.execute(
            f"""
            DROP POLICY IF EXISTS "{policy}" ON public."{table}";
            CREATE POLICY "{policy}" ON public."{table}"
              FOR ALL TO authenticated
              USING (user_id = (SELECT private.current_app_user_id()))
              WITH CHECK (user_id = (SELECT private.current_app_user_id()));
            """
        )

    op.execute(
        """
        -- career_assessments: direct auth_user_id + internal user_id verification
        DROP POLICY IF EXISTS career_assessments_own_all ON public.career_assessments;
        CREATE POLICY career_assessments_own_all ON public.career_assessments
          FOR ALL TO authenticated
          USING (auth_user_id = (SELECT auth.uid()))
          WITH CHECK (
            auth_user_id = (SELECT auth.uid())
            AND user_id = (SELECT private.current_app_user_id())
          );

        -- career_roadmaps: direct auth_user_id + internal user_id verification
        DROP POLICY IF EXISTS career_roadmaps_own_all ON public.career_roadmaps;
        CREATE POLICY career_roadmaps_own_all ON public.career_roadmaps
          FOR ALL TO authenticated
          USING (auth_user_id = (SELECT auth.uid()))
          WITH CHECK (
            auth_user_id = (SELECT auth.uid())
            AND user_id = (SELECT private.current_app_user_id())
          );

        -- roadmap_milestones: direct auth_user_id + user_id + parent roadmap ownership check
        DROP POLICY IF EXISTS roadmap_milestones_own_all ON public.roadmap_milestones;
        CREATE POLICY roadmap_milestones_own_all ON public.roadmap_milestones
          FOR ALL TO authenticated
          USING (auth_user_id = (SELECT auth.uid()))
          WITH CHECK (
            auth_user_id = (SELECT auth.uid())
            AND user_id = (SELECT private.current_app_user_id())
            AND EXISTS (
              SELECT 1
              FROM public.career_roadmaps r
              WHERE r.id = roadmap_id
                AND r.auth_user_id = (SELECT auth.uid())
            )
          );
        """
    )


def downgrade() -> None:
    is_pg = _is_postgres()

    if is_pg:
        for table in OWNER_TABLES_VIA_USER_ID:
            op.execute(f'DROP POLICY IF EXISTS "{table}_own_all" ON public."{table}";')
        op.execute(
            """
            DROP POLICY IF EXISTS roadmap_milestones_own_all ON public.roadmap_milestones;
            DROP POLICY IF EXISTS career_roadmaps_own_all ON public.career_roadmaps;
            DROP POLICY IF EXISTS career_assessments_own_all ON public.career_assessments;
            DROP POLICY IF EXISTS career_roles_delete_own ON public.career_roles;
            DROP POLICY IF EXISTS career_roles_update_own ON public.career_roles;
            DROP POLICY IF EXISTS career_roles_insert_own ON public.career_roles;
            DROP POLICY IF EXISTS career_roles_select_catalog_or_own ON public.career_roles;
            DROP POLICY IF EXISTS users_update_own ON public.users;
            DROP POLICY IF EXISTS users_select_own ON public.users;

            DROP TRIGGER IF EXISTS trg_roadmap_milestones_updated_at ON public.roadmap_milestones;
            DROP TRIGGER IF EXISTS trg_career_roadmaps_updated_at ON public.career_roadmaps;
            DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
            """
        )
        for table in ALL_PUBLIC_TABLES:
            op.execute(f'ALTER TABLE public."{table}" DISABLE ROW LEVEL SECURITY;')

    op.drop_index("idx_roadmap_milestones_auth_user_id", table_name="roadmap_milestones")
    op.drop_index("idx_roadmap_milestones_roadmap_id", table_name="roadmap_milestones")
    op.drop_table("roadmap_milestones")

    if is_pg:
        op.execute("DROP INDEX IF EXISTS public.idx_career_roadmaps_single_active;")
    op.drop_index("idx_career_roadmaps_auth_user_id", table_name="career_roadmaps")
    op.drop_index("idx_career_roadmaps_user_id", table_name="career_roadmaps")
    op.drop_table("career_roadmaps")

    op.drop_index("idx_career_assessments_auth_user_id", table_name="career_assessments")
    op.drop_index("idx_career_assessments_user_id", table_name="career_assessments")
    op.drop_table("career_assessments")

    if is_pg:
        op.execute(
            """
            DROP FUNCTION IF EXISTS private.handle_new_auth_user();
            DROP FUNCTION IF EXISTS private.set_updated_at();
            DROP FUNCTION IF EXISTS private.current_app_user_id();
            DROP SCHEMA IF EXISTS private;
            ALTER TABLE public.users DROP CONSTRAINT IF EXISTS fk_users_auth_user_id;
            """
        )

    op.drop_index("idx_users_auth_user_id", table_name="users")
    op.drop_constraint("uq_users_auth_user_id", "users", type_="unique")
    op.drop_column("users", "auth_user_id")
