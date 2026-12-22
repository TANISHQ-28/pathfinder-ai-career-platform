# Pathfinder AI — Python FastAPI Backend

Standalone FastAPI + SQLAlchemy 2.0 + Pydantic + Alembic backend targeting **Supabase PostgreSQL** with the official **`google-genai` Python SDK**, designed for deployment on **Render** alongside the **Vercel** React frontend.

> **Important Honesty Note:** The AI Studio preview container only provides `python3` 3.11.2 without `pip`, `uvicorn`, `alembic`, `pytest`, or `pg_dump`. Syntax validation (`python3 -m py_compile`) was executed on all Python files in this directory, while live dependency installation, Alembic migrations, `pytest`, `pg_dump`/`pg_restore`, and Supabase/Gemini runtime tests must be executed in your local environment or on Render/Supabase.

## 1. Local Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # Fill in Supabase DATABASE_URL, DIRECT_URL, GEMINI_API_KEY, ALLOWED_ORIGINS
```

## 2. Database Backup & Migration (Cloud SQL → Supabase PostgreSQL)

**Never drop, truncate, or overwrite your original Cloud SQL database during migration.**

### Step A — Create a Full Read-Only Backup of Cloud SQL
```bash
mkdir -p backups
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Custom archive backup (for pg_restore)
pg_dump --format=custom --no-owner --no-acl \
  --file="backups/pathfinder_cloudsql_${TIMESTAMP}.dump" \
  "$CLOUD_SQL_DATABASE_URL"

# Plain SQL backup (human-readable safety copy)
pg_dump --no-owner --no-acl \
  --file="backups/pathfinder_cloudsql_${TIMESTAMP}.sql" \
  "$CLOUD_SQL_DATABASE_URL"
```

### Step B — Restore Backup into Supabase PostgreSQL
Use Supabase's **Direct connection** URL (`DIRECT_URL`, TLS enabled):
```bash
pg_restore --no-owner --no-acl --if-exists --clean=false \
  --dbname="$SUPABASE_DIRECT_URL" \
  "backups/pathfinder_cloudsql_${TIMESTAMP}.dump"
```

### Step C — Align PostgreSQL Serial Sequences
```sql
DO $$
DECLARE
  tbl text;
  seq text;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'users','sessions','career_profiles','career_analyses','mentor_messages',
      'career_roles','user_skills','assessment_attempts','interview_sessions',
      'user_projects','progress_records','activity_logs'
    ])
  LOOP
    seq := pg_get_serial_sequence(tbl, 'id');
    IF seq IS NOT NULL THEN
      EXECUTE format('SELECT setval(%L, COALESCE((SELECT MAX(id) FROM %I), 1), (SELECT COUNT(*) > 0 FROM %I))', seq, tbl, tbl);
    END IF;
  END LOOP;
END $$;
```

### Step D — Align Alembic Version
- **After restoring an existing Cloud SQL dump:** `alembic stamp head`
- **For a brand-new empty Supabase database:** `alembic upgrade head`

### Step E — Verify 100% Data Integrity (Read-Only)
```bash
SOURCE_DATABASE_URL="$CLOUD_SQL_DATABASE_URL" \
TARGET_DATABASE_URL="$SUPABASE_DIRECT_URL" \
python scripts/verify_migration.py
```

## 3. Run Tests & Start FastAPI

```bash
pytest -v
uvicorn app.main:app --reload --port 8000
```

Verify health endpoint:
```bash
curl http://localhost:8000/api/health
```

## 4. Production Deployment

- **Supabase:** Create project, copy pooled `DATABASE_URL` and direct `DIRECT_URL` (append `?sslmode=require`).
- **Render (Backend):** Deploy `backend/` using the root `render.yaml` (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`). Configure secrets in Render Dashboard (`DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ALLOWED_ORIGINS`, optional Firebase Admin credentials).
- **Vercel (Frontend):** Deploy root React app using `vercel.json`. Keep `VITE_API_BASE_URL` pointing to your Render FastAPI URL **only after** all 8 acceptance gates pass (API health, Supabase connectivity, Alembic, endpoints, CRUD, Gemini calls, UI regression check, and database row-count verification).
