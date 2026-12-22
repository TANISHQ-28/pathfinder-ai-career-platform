-- ============================================================================
-- REFERENCE ONLY — DO NOT EXECUTE INDEPENDENTLY IF USING ALEMBIC!
-- ============================================================================
-- Alembic (`backend/migrations/versions/0001_initial_schema.py` ->
-- `0002_supabase_auth_history_rls.py`) is the single source of truth for
-- Pathfinder AI database migrations.
--
-- This file mirrors revision `0002_supabase_auth_history_rls` for audit,
-- review, or emergency manual deployment reference (assuming baseline 12 tables
-- from `0001_initial_schema` already exist).
-- ============================================================================

-- 1. Link public.users to Supabase Auth (auth.users)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID;

ALTER TABLE public.users
  ADD CONSTRAINT uq_users_auth_user_id UNIQUE (auth_user_id);

CREATE INDEX IF NOT EXISTS idx_users_auth_user_id ON public.users(auth_user_id);

ALTER TABLE public.users
  ADD CONSTRAINT fk_users_auth_user_id
  FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Non-exposed `private` schema for SECURITY DEFINER helpers & triggers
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
-- Does NOT blindly auto-link existing unverified email rows.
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

-- 3. New table: career_assessments (diagnostic responses & results history)
CREATE TABLE IF NOT EXISTS public.career_assessments (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  auth_user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  responses      JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  target_roles   JSONB NOT NULL DEFAULT '[]'::jsonb,
  weekly_hours   INTEGER NOT NULL DEFAULT 12 CHECK (weekly_hours >= 1 AND weekly_hours <= 168),
  timeline_weeks INTEGER NOT NULL DEFAULT 6 CHECK (timeline_weeks >= 1 AND timeline_weeks <= 104),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_career_assessments_user_id
  ON public.career_assessments(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_career_assessments_auth_user_id
  ON public.career_assessments(auth_user_id, created_at);

-- 4. New table: career_roadmaps (multiple saved roadmaps per user)
CREATE TABLE IF NOT EXISTS public.career_roadmaps (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  auth_user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assessment_id  INTEGER REFERENCES public.career_assessments(id) ON DELETE SET NULL,
  title          TEXT NOT NULL,
  target_roles   JSONB NOT NULL DEFAULT '[]'::jsonb,
  analysis       JSONB NOT NULL,
  source         TEXT NOT NULL DEFAULT 'diagnosis'
                 CHECK (source IN ('diagnosis', 'customization', 'mentor')),
  change_summary TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_career_roadmaps_user_id
  ON public.career_roadmaps(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_career_roadmaps_auth_user_id
  ON public.career_roadmaps(auth_user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_career_roadmaps_single_active
  ON public.career_roadmaps(user_id)
  WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_career_roadmaps_updated_at ON public.career_roadmaps;
CREATE TRIGGER trg_career_roadmaps_updated_at
  BEFORE UPDATE ON public.career_roadmaps
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- 5. New table: roadmap_milestones (normalized milestones & completion status)
CREATE TABLE IF NOT EXISTS public.roadmap_milestones (
  id              SERIAL PRIMARY KEY,
  roadmap_id      INTEGER NOT NULL REFERENCES public.career_roadmaps(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  auth_user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_number     INTEGER,
  milestone_key   TEXT NOT NULL,
  milestone_type  TEXT NOT NULL DEFAULT 'task'
                  CHECK (milestone_type IN ('week', 'task', 'project_milestone')),
  title           TEXT NOT NULL,
  detail          TEXT NOT NULL DEFAULT '',
  category        TEXT,
  estimated_hours INTEGER,
  status          TEXT NOT NULL DEFAULT 'not_started'
                  CHECK (status IN ('not_started', 'in_progress', 'completed')),
  is_completed    BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at    TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_roadmap_milestone_key UNIQUE (roadmap_id, milestone_key)
);

CREATE INDEX IF NOT EXISTS idx_roadmap_milestones_roadmap_id
  ON public.roadmap_milestones(roadmap_id, week_number);
CREATE INDEX IF NOT EXISTS idx_roadmap_milestones_auth_user_id
  ON public.roadmap_milestones(auth_user_id);

DROP TRIGGER IF EXISTS trg_roadmap_milestones_updated_at ON public.roadmap_milestones;
CREATE TRIGGER trg_roadmap_milestones_updated_at
  BEFORE UPDATE ON public.roadmap_milestones
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- 6. Enable RLS on all 15 public tables
ALTER TABLE public.users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_profiles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_analyses     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mentor_messages     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_roles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_skills         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_sessions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_projects       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_records    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_assessments  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.career_roadmaps     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_milestones  ENABLE ROW LEVEL SECURITY;

-- 7. Table-level & column-level privileges
REVOKE ALL ON TABLE public.sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, uid, auth_user_id, email, full_name, auth_provider, created_at, updated_at)
  ON TABLE public.users TO authenticated;
GRANT UPDATE (full_name, updated_at) ON TABLE public.users TO authenticated;

REVOKE ALL ON TABLE public.career_assessments FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.career_roadmaps FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.roadmap_milestones FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.career_assessments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.career_roadmaps TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.roadmap_milestones TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.career_assessments_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.career_roadmaps_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.roadmap_milestones_id_seq TO authenticated;

REVOKE ALL ON TABLE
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
FROM PUBLIC, anon;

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

-- 8. RLS Policies (TO authenticated, (SELECT auth.uid()), USING + WITH CHECK)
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

DROP POLICY IF EXISTS career_profiles_own_all ON public.career_profiles;
CREATE POLICY career_profiles_own_all ON public.career_profiles
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS career_analyses_own_all ON public.career_analyses;
CREATE POLICY career_analyses_own_all ON public.career_analyses
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS mentor_messages_own_all ON public.mentor_messages;
CREATE POLICY mentor_messages_own_all ON public.mentor_messages
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS user_skills_own_all ON public.user_skills;
CREATE POLICY user_skills_own_all ON public.user_skills
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS assessment_attempts_own_all ON public.assessment_attempts;
CREATE POLICY assessment_attempts_own_all ON public.assessment_attempts
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS interview_sessions_own_all ON public.interview_sessions;
CREATE POLICY interview_sessions_own_all ON public.interview_sessions
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS user_projects_own_all ON public.user_projects;
CREATE POLICY user_projects_own_all ON public.user_projects
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS progress_records_own_all ON public.progress_records;
CREATE POLICY progress_records_own_all ON public.progress_records
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS activity_logs_own_all ON public.activity_logs;
CREATE POLICY activity_logs_own_all ON public.activity_logs
  FOR ALL TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()))
  WITH CHECK (user_id = (SELECT private.current_app_user_id()));

DROP POLICY IF EXISTS career_assessments_own_all ON public.career_assessments;
CREATE POLICY career_assessments_own_all ON public.career_assessments
  FOR ALL TO authenticated
  USING (auth_user_id = (SELECT auth.uid()))
  WITH CHECK (
    auth_user_id = (SELECT auth.uid())
    AND user_id = (SELECT private.current_app_user_id())
  );

DROP POLICY IF EXISTS career_roadmaps_own_all ON public.career_roadmaps;
CREATE POLICY career_roadmaps_own_all ON public.career_roadmaps
  FOR ALL TO authenticated
  USING (auth_user_id = (SELECT auth.uid()))
  WITH CHECK (
    auth_user_id = (SELECT auth.uid())
    AND user_id = (SELECT private.current_app_user_id())
  );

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
