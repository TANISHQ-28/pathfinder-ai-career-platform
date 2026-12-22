"""Read-only verification script comparing Cloud SQL source vs Supabase PostgreSQL target.

Usage (run locally or in CI after pg_restore; NEVER modifies either database):
    SOURCE_DATABASE_URL="postgresql+psycopg://..." \
    TARGET_DATABASE_URL="postgresql+psycopg://...?sslmode=require" \
    python scripts/verify_migration.py
"""

from __future__ import annotations

import os
import sys

from sqlalchemy import create_engine, inspect, text

EXPECTED_TABLES = [
    "users",
    "sessions",
    "career_profiles",
    "career_analyses",
    "mentor_messages",
    "career_roles",
    "user_skills",
    "assessment_attempts",
    "interview_sessions",
    "user_projects",
    "progress_records",
    "activity_logs",
]

FK_CHECKS = [
    ("sessions", "user_id"),
    ("career_profiles", "user_id"),
    ("career_analyses", "user_id"),
    ("mentor_messages", "user_id"),
    ("user_skills", "user_id"),
    ("assessment_attempts", "user_id"),
    ("interview_sessions", "user_id"),
    ("user_projects", "user_id"),
    ("progress_records", "user_id"),
    ("activity_logs", "user_id"),
]


def _normalize(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def main() -> int:
    source_url = os.getenv("SOURCE_DATABASE_URL", "").strip()
    target_url = os.getenv("TARGET_DATABASE_URL", "").strip()
    if not source_url or not target_url:
        print("Set both SOURCE_DATABASE_URL and TARGET_DATABASE_URL.", file=sys.stderr)
        return 2

    src_engine = create_engine(_normalize(source_url), pool_pre_ping=True)
    dst_engine = create_engine(_normalize(target_url), pool_pre_ping=True)

    src_tables = set(inspect(src_engine).get_table_names(schema="public"))
    dst_tables = set(inspect(dst_engine).get_table_names(schema="public"))

    failures = 0
    print("=== Table & Row-Count Parity Check ===")
    with src_engine.connect() as src, dst_engine.connect() as dst:
        for table in EXPECTED_TABLES:
            if table not in src_tables or table not in dst_tables:
                print(f"[FAIL] Missing table '{table}' (src={table in src_tables}, dst={table in dst_tables})")
                failures += 1
                continue
            src_count = src.execute(text(f'SELECT COUNT(*) FROM "{table}"')).scalar_one()
            dst_count = dst.execute(text(f'SELECT COUNT(*) FROM "{table}"')).scalar_one()
            status = "OK" if src_count == dst_count else "FAIL"
            if status == "FAIL":
                failures += 1
            print(f"[{status}] {table}: source={src_count}, target={dst_count}")

        print("\n=== Target Foreign-Key Orphan Check ===")
        for table, fk_col in FK_CHECKS:
            if table not in dst_tables:
                continue
            orphans = dst.execute(
                text(
                    f'SELECT COUNT(*) FROM "{table}" t '
                    f'LEFT JOIN "users" u ON u.id = t."{fk_col}" '
                    f'WHERE t."{fk_col}" IS NOT NULL AND u.id IS NULL'
                )
            ).scalar_one()
            status = "OK" if orphans == 0 else "FAIL"
            if status == "FAIL":
                failures += 1
            print(f"[{status}] {table}.{fk_col} orphans={orphans}")

    print("\nResult:", "PASS — Migration integrity verified." if failures == 0 else f"FAIL — {failures} issue(s) found.")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
