"""SQL persistence and credential auth layer for PathFinder AI (Streamlit).

Supports local SQLite by default (pathfinder.db) and switches to PostgreSQL
automatically when SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME are set.
All queries are strictly parameterized and passwords are stored as salted scrypt hashes.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

DB_PATH = Path(__file__).resolve().parent / "pathfinder.db"
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _use_postgres() -> bool:
    return all(
        os.environ.get(k)
        for k in ("SQL_HOST", "SQL_USER", "SQL_PASSWORD", "SQL_DB_NAME")
    )


def _placeholder() -> str:
    return "%s" if _use_postgres() else "?"


@contextmanager
def get_conn() -> Iterator[Any]:
    if _use_postgres():
        import psycopg2  # type: ignore[import-untyped]
        import psycopg2.extras  # type: ignore[import-untyped]

        conn = psycopg2.connect(
            host=os.environ["SQL_HOST"],
            user=os.environ["SQL_USER"],
            password=os.environ["SQL_PASSWORD"],
            dbname=os.environ["SQL_DB_NAME"],
            port=int(os.environ.get("SQL_PORT", "5432")),
            cursor_factory=psycopg2.extras.RealDictCursor,
        )
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def _execute(conn: Any, sql: str, params: tuple[Any, ...] = ()) -> Any:
    if _use_postgres():
        cur = conn.cursor()
        cur.execute(sql, params)
        return cur
    return conn.execute(sql, params)


def _row_to_dict(row: Any) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)


def init_db() -> None:
    """Create tables if they do not exist."""
    pk_sql = (
        "SERIAL PRIMARY KEY"
        if _use_postgres()
        else "INTEGER PRIMARY KEY AUTOINCREMENT"
    )
    with get_conn() as conn:
        _execute(
            conn,
            f"""
            CREATE TABLE IF NOT EXISTS users (
                id {pk_sql},
                email TEXT UNIQUE NOT NULL,
                full_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """,
        )
        _execute(
            conn,
            f"""
            CREATE TABLE IF NOT EXISTS career_profiles (
                id {pk_sql},
                user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                status TEXT NOT NULL,
                recent_work_summary TEXT NOT NULL,
                primary_struggle TEXT NOT NULL,
                target_roles_json TEXT NOT NULL,
                weekly_hours INTEGER NOT NULL,
                uploaded_resume_json TEXT,
                updated_at TEXT NOT NULL
            )
            """,
        )
        _execute(
            conn,
            f"""
            CREATE TABLE IF NOT EXISTS career_analyses (
                id {pk_sql},
                user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                analysis_json TEXT NOT NULL,
                completed_ids_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """,
        )
        _execute(
            conn,
            f"""
            CREATE TABLE IF NOT EXISTS mentor_messages (
                id {pk_sql},
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                persona TEXT NOT NULL,
                suggested_roadmap_json TEXT,
                created_at TEXT NOT NULL
            )
            """,
        )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=32,
    )
    return f"{salt.hex()}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, hash_hex = stored_hash.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except ValueError:
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=len(expected),
    )
    return hmac.compare_digest(derived, expected)


def signup_user(full_name: str, email: str, password: str) -> tuple[dict[str, Any] | None, str | None]:
    clean_name = full_name.strip()
    clean_email = email.strip().lower()
    if len(clean_name) < 2:
        return None, "Please enter your full name."
    if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        return None, "Please enter a valid email address."
    if len(password) < 8:
        return None, "Password must be at least 8 characters long."

    p = _placeholder()
    now = _utc_now()
    pw_hash = hash_password(password)

    with get_conn() as conn:
        existing = _execute(
            conn, f"SELECT id FROM users WHERE email = {p}", (clean_email,)
        ).fetchone()
        if existing:
            return None, "An account with this email already exists."

        if _use_postgres():
            row = _execute(
                conn,
                f"""
                INSERT INTO users (email, full_name, password_hash, created_at)
                VALUES ({p}, {p}, {p}, {p})
                RETURNING id, email, full_name, created_at
                """,
                (clean_email, clean_name, pw_hash, now),
            ).fetchone()
            return _row_to_dict(row), None

        cur = _execute(
            conn,
            f"""
            INSERT INTO users (email, full_name, password_hash, created_at)
            VALUES ({p}, {p}, {p}, {p})
            """,
            (clean_email, clean_name, pw_hash, now),
        )
        user_id = cur.lastrowid
        return {
            "id": user_id,
            "email": clean_email,
            "full_name": clean_name,
            "created_at": now,
        }, None


def login_user(email: str, password: str) -> tuple[dict[str, Any] | None, str | None]:
    clean_email = email.strip().lower()
    if not clean_email or not password:
        return None, "Please enter both email and password."

    p = _placeholder()
    with get_conn() as conn:
        row = _execute(
            conn,
            f"SELECT id, email, full_name, password_hash, created_at FROM users WHERE email = {p}",
            (clean_email,),
        ).fetchone()
    user = _row_to_dict(row)
    if not user or not verify_password(password, user["password_hash"]):
        return None, "Invalid email or password."

    return {
        "id": user["id"],
        "email": user["email"],
        "full_name": user["full_name"],
        "created_at": user["created_at"],
    }, None


def get_workspace(user_id: int) -> dict[str, Any]:
    p = _placeholder()
    with get_conn() as conn:
        prof_row = _execute(
            conn, f"SELECT * FROM career_profiles WHERE user_id = {p}", (user_id,)
        ).fetchone()
        ana_row = _execute(
            conn, f"SELECT * FROM career_analyses WHERE user_id = {p}", (user_id,)
        ).fetchone()
        msg_rows = _execute(
            conn,
            f"""
            SELECT id, role, content, persona, suggested_roadmap_json, created_at
            FROM mentor_messages
            WHERE user_id = {p}
            ORDER BY id ASC
            """,
            (user_id,),
        ).fetchall()

    prof = _row_to_dict(prof_row)
    profile_data = None
    if prof:
        profile_data = {
            "status": prof["status"],
            "recent_work_summary": prof["recent_work_summary"],
            "primary_struggle": prof["primary_struggle"],
            "target_roles": json.loads(prof["target_roles_json"]),
            "weekly_hours": int(prof["weekly_hours"]),
            "uploaded_resume": json.loads(prof["uploaded_resume_json"])
            if prof["uploaded_resume_json"]
            else None,
        }

    ana = _row_to_dict(ana_row)
    analysis_data = json.loads(ana["analysis_json"]) if ana else None
    completed_ids = json.loads(ana["completed_ids_json"]) if ana else []

    messages = []
    for r in msg_rows:
        d = _row_to_dict(r)
        if d:
            messages.append(
                {
                    "id": d["id"],
                    "role": d["role"],
                    "content": d["content"],
                    "persona": d["persona"],
                    "suggested_roadmap": json.loads(d["suggested_roadmap_json"])
                    if d["suggested_roadmap_json"]
                    else None,
                    "created_at": d["created_at"],
                }
            )

    return {
        "profile": profile_data,
        "analysis": analysis_data,
        "completed_ids": completed_ids,
        "messages": messages,
    }


def save_profile(user_id: int, profile: dict[str, Any]) -> None:
    p = _placeholder()
    now = _utc_now()
    target_roles_json = json.dumps(profile.get("target_roles", []))
    resume_json = (
        json.dumps(profile["uploaded_resume"])
        if profile.get("uploaded_resume")
        else None
    )

    with get_conn() as conn:
        _execute(
            conn,
            f"""
            INSERT INTO career_profiles
                (user_id, status, recent_work_summary, primary_struggle, target_roles_json, weekly_hours, uploaded_resume_json, updated_at)
            VALUES ({p}, {p}, {p}, {p}, {p}, {p}, {p}, {p})
            ON CONFLICT(user_id) DO UPDATE SET
                status = excluded.status,
                recent_work_summary = excluded.recent_work_summary,
                primary_struggle = excluded.primary_struggle,
                target_roles_json = excluded.target_roles_json,
                weekly_hours = excluded.weekly_hours,
                uploaded_resume_json = excluded.uploaded_resume_json,
                updated_at = excluded.updated_at
            """,
            (
                user_id,
                profile.get("status", "undergrad"),
                profile.get("recent_work_summary", ""),
                profile.get("primary_struggle", "No clear direction"),
                target_roles_json,
                int(profile.get("weekly_hours", 10)),
                resume_json,
                now,
            ),
        )


def save_analysis(
    user_id: int, analysis: dict[str, Any], completed_ids: list[str]
) -> None:
    p = _placeholder()
    now = _utc_now()
    with get_conn() as conn:
        _execute(
            conn,
            f"""
            INSERT INTO career_analyses (user_id, analysis_json, completed_ids_json, updated_at)
            VALUES ({p}, {p}, {p}, {p})
            ON CONFLICT(user_id) DO UPDATE SET
                analysis_json = excluded.analysis_json,
                completed_ids_json = excluded.completed_ids_json,
                updated_at = excluded.updated_at
            """,
            (user_id, json.dumps(analysis), json.dumps(completed_ids), now),
        )


def update_completed_ids(user_id: int, completed_ids: list[str]) -> None:
    p = _placeholder()
    now = _utc_now()
    with get_conn() as conn:
        _execute(
            conn,
            f"UPDATE career_analyses SET completed_ids_json = {p}, updated_at = {p} WHERE user_id = {p}",
            (json.dumps(completed_ids), now, user_id),
        )


def append_message(
    user_id: int,
    role: str,
    content: str,
    persona: str,
    suggested_roadmap: dict[str, Any] | None = None,
) -> None:
    p = _placeholder()
    now = _utc_now()
    suggested_json = (
        json.dumps(suggested_roadmap) if suggested_roadmap is not None else None
    )
    with get_conn() as conn:
        _execute(
            conn,
            f"""
            INSERT INTO mentor_messages (user_id, role, content, persona, suggested_roadmap_json, created_at)
            VALUES ({p}, {p}, {p}, {p}, {p}, {p})
            """,
            (user_id, role, content, persona, suggested_json, now),
        )


def clear_messages(user_id: int) -> None:
    p = _placeholder()
    with get_conn() as conn:
        _execute(conn, f"DELETE FROM mentor_messages WHERE user_id = {p}", (user_id,))
