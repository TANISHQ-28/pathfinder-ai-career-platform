"""Tests for Supabase JWT verification, roadmap history, milestone sync, and user isolation."""

from __future__ import annotations

import importlib.util
import pathlib
import time
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import select

from app.core import config as config_module
from app.core import security
from app.models.entities import (
    CareerAnalysis,
    CareerAssessment,
    CareerProfile,
    CareerRoadmap,
    RoadmapMilestone,
    User,
)
from app.schemas.diagnosis import CareerAnalysisResponse as CareerAnalysisSchema


TEST_SUPABASE_URL = "https://example-project.supabase.co"
TEST_ISSUER = f"{TEST_SUPABASE_URL}/auth/v1"


@pytest.fixture()
def rsa_keypair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    return private_key, public_key


@pytest.fixture()
def configure_supabase_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key")
    monkeypatch.setenv("SUPABASE_JWT_AUDIENCE", "authenticated")
    config_module.get_settings.cache_clear()
    yield
    config_module.get_settings.cache_clear()


def _make_rs256_token(private_key, **overrides):
    now = int(time.time())
    payload = {
        "iss": TEST_ISSUER,
        "aud": "authenticated",
        "sub": str(uuid.uuid4()),
        "email": "student@example.com",
        "role": "authenticated",
        "exp": now + 3600,
        "iat": now,
        "app_metadata": {"provider": "email"},
        "user_metadata": {"full_name": "Test Student"},
    }
    payload.update(overrides)
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})


def _sample_analysis_dict(role_title: str = "Backend Engineer", suffix: str = "v1") -> dict:
    return {
        "generatedAt": "2026-12-21T12:00:00Z",
        "momentumAudit": {
            "headline": f"{role_title} Momentum {suffix}",
            "summary": "Solid foundations with targeted backend gaps.",
            "whatWorked": ["Consistent coding"],
            "whatStalled": ["No deployed API yet"],
            "honestVerdict": "Build and ship one real API.",
        },
        "studyApproach": {
            "strategyName": "Ship-First Track",
            "coreShift": "Move from tutorials to API projects.",
            "weeklySplit": "60% build / 40% learn",
            "actionRules": [{"title": "Ship weekly", "detail": "Deploy small increments."}],
        },
        "recommendedPaths": [
            {
                "title": role_title,
                "fitSummary": "Strong alignment",
                "keyDifferentiator": "Python + SQL",
                "readinessTimeline": "6 weeks",
            }
        ],
        "skills": {
            "existing": [{"name": "Python", "currentLevel": "Intermediate", "evidence": "Coursework"}],
            "missing": [
                {
                    "name": "PostgreSQL",
                    "priority": "Core",
                    "whyItMatters": "Production data layer",
                    "estimatedWeeks": "2 weeks",
                    "learningResources": ["Postgres docs"],
                }
            ],
        },
        "roadmap": [
            {
                "weekNumber": 1,
                "title": f"Foundations {suffix}",
                "focusArea": "APIs",
                "milestoneOutcome": "Ship FastAPI health endpoint",
                "estimatedHours": 10,
                "tasks": [
                    {
                        "id": f"w1-t1-{suffix}",
                        "title": "Build auth middleware",
                        "detail": "Verify JWTs safely",
                        "estimatedHours": 4,
                        "category": "Build",
                    },
                    {
                        "id": f"w1-t2-{suffix}",
                        "title": "Write unit tests",
                        "detail": "Test isolation",
                        "estimatedHours": 6,
                        "category": "Practice",
                    },
                ],
                "topics": ["FastAPI"],
                "requiredSkills": ["Python"],
                "resources": ["FastAPI docs"],
            }
        ],
        "projects": [
            {
                "id": f"proj-1-{suffix}",
                "title": f"API Portfolio {suffix}",
                "tagline": "Deploy a production-ready API",
                "problemStatement": "Prove backend engineering skills",
                "skillGapsClosed": ["PostgreSQL"],
                "techStack": ["FastAPI", "PostgreSQL"],
                "milestones": [
                    {"id": f"p1-m1-{suffix}", "text": "Design schema & migrations"},
                ],
                "portfolioPitch": "End-to-end backend API with RLS.",
            }
        ],
    }


def _mock_jwks_public_key(monkeypatch, public_key):
    fake_client = MagicMock()
    fake_client.get_signing_key_from_jwt.return_value = SimpleNamespace(key=public_key)
    monkeypatch.setattr(security, "_get_supabase_jwk_client", lambda *_args, **_kwargs: fake_client)


def test_supabase_rs256_jwt_valid_and_auto_provisions_user(
    client, db_session, rsa_keypair, configure_supabase_env, monkeypatch
):
    private_key, public_key = rsa_keypair
    _mock_jwks_public_key(monkeypatch, public_key)

    sub = str(uuid.uuid4())
    token = _make_rs256_token(
        private_key,
        sub=sub,
        email="alice@example.com",
        user_metadata={"full_name": "Alice Chen"},
    )

    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    body = res.json()["user"]
    assert body["email"] == "alice@example.com"
    assert body["fullName"] == "Alice Chen"
    assert body["authUserId"] == sub

    db_user = db_session.scalar(select(User).where(User.auth_user_id == uuid.UUID(sub)))
    assert db_user is not None
    profile = db_session.scalar(select(CareerProfile).where(CareerProfile.user_id == db_user.id))
    assert profile is not None


@pytest.mark.parametrize(
    "bad_overrides",
    [
        {"exp": int(time.time()) - 60},
        {"iss": "https://evil.example.com/auth/v1"},
        {"aud": "wrong-audience"},
        {"role": "anon"},
        {"is_anonymous": True},
        {"email": ""},
        {"sub": "not-a-valid-uuid"},
    ],
)
def test_supabase_jwt_rejects_invalid_claims(
    client, rsa_keypair, configure_supabase_env, monkeypatch, bad_overrides
):
    private_key, public_key = rsa_keypair
    _mock_jwks_public_key(monkeypatch, public_key)

    token = _make_rs256_token(private_key, **bad_overrides)
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401


def test_supabase_hs256_fallback_uses_auth_api(client, configure_supabase_env, monkeypatch):
    sub = str(uuid.uuid4())
    token = jwt.encode(
        {"sub": sub, "email": "hs@example.com", "exp": int(time.time()) + 3600},
        "dummy-hs256-secret-never-trusted-locally",
        algorithm="HS256",
    )

    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.json.return_value = {
        "id": sub,
        "email": "hs@example.com",
        "email_confirmed_at": "2026-12-21T12:00:00Z",
        "app_metadata": {"provider": "email"},
        "user_metadata": {"full_name": "HS User"},
    }
    monkeypatch.setattr(security.httpx, "get", lambda *a, **kw: fake_resp)

    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    assert res.json()["user"]["email"] == "hs@example.com"


def test_supabase_jwt_refuses_to_hijack_existing_legacy_email(
    client, db_session, rsa_keypair, configure_supabase_env, monkeypatch
):
    legacy_user = User(
        uid="local:legacy-1",
        auth_user_id=None,
        email="victim@example.com",
        full_name="Legacy Victim",
        auth_provider="email",
        password_hash="scrypt:salt:hash",
    )
    db_session.add(legacy_user)
    db_session.commit()

    private_key, public_key = rsa_keypair
    _mock_jwks_public_key(monkeypatch, public_key)
    token = _make_rs256_token(private_key, email="victim@example.com")

    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 409


def test_roadmap_history_milestone_sync_and_cross_user_isolation(
    client, db_session, rsa_keypair, configure_supabase_env, monkeypatch
):
    private_key, public_key = rsa_keypair
    _mock_jwks_public_key(monkeypatch, public_key)

    alice_token = _make_rs256_token(
        private_key, sub=str(uuid.uuid4()), email="alice@test.io", user_metadata={"full_name": "Alice"}
    )
    bob_token = _make_rs256_token(
        private_key, sub=str(uuid.uuid4()), email="bob@test.io", user_metadata={"full_name": "Bob"}
    )
    alice_headers = {"Authorization": f"Bearer {alice_token}"}
    bob_headers = {"Authorization": f"Bearer {bob_token}"}

    # Mock Gemini diagnosis generator to stay completely offline
    calls = {"count": 0}

    def fake_diagnosis(_profile, **_kwargs):
        calls["count"] += 1
        suffix = f"v{calls['count']}"
        role = "Backend Engineer" if calls["count"] == 1 else "AI Engineer"
        return CareerAnalysisSchema.model_validate(_sample_analysis_dict(role, suffix))

    import app.api.routes.diagnosis as diagnosis_route

    monkeypatch.setattr(diagnosis_route, "generate_career_diagnosis", fake_diagnosis)

    # 1. Alice runs diagnosis twice -> 2 saved roadmaps, 2 assessments, only latest active
    r1 = client.post(
        "/api/analyze",
        headers=alice_headers,
        json={
            "profile": {
                "targetRoles": ["Backend Engineer"],
                "recentWorkSummary": "Built Python CLI tools and learned SQL basics.",
                "weeklyHours": 12,
                "timelineWeeks": 6,
            }
        },
    )
    assert r1.status_code == 200
    roadmap_1_id = r1.json()["roadmapId"]
    assert r1.json()["assessmentId"] > 0

    r2 = client.post(
        "/api/analyze",
        headers=alice_headers,
        json={
            "profile": {
                "targetRoles": ["AI Engineer"],
                "recentWorkSummary": "Completed FastAPI APIs and started RAG experiments.",
                "weeklyHours": 15,
                "timelineWeeks": 8,
            }
        },
    )
    assert r2.status_code == 200
    roadmap_2_id = r2.json()["roadmapId"]
    assert roadmap_2_id != roadmap_1_id

    # Verify Alice has 2 saved roadmaps & only roadmap_2 is active
    listed = client.get("/api/roadmaps", headers=alice_headers)
    assert listed.status_code == 200
    roadmaps = listed.json()["roadmaps"]
    assert len(roadmaps) == 2
    by_id = {r["id"]: r for r in roadmaps}
    assert by_id[roadmap_1_id]["isActive"] is False
    assert by_id[roadmap_2_id]["isActive"] is True
    assert by_id[roadmap_2_id]["totalTasks"] == 3  # 2 week tasks + 1 project milestone

    # Verify Alice's diagnostic assessment history has 2 records
    hist = client.get("/api/assessments/history", headers=alice_headers)
    assert hist.status_code == 200
    assert len(hist.json()["assessments"]) == 2

    # 2. Check task & week milestone sync on active roadmap (roadmap_2)
    prog_res = client.put(
        "/api/workspace/progress",
        headers=alice_headers,
        json={"completedIds": ["w1-t1-v2"]},
    )
    assert prog_res.status_code == 200

    ms_res = client.put(
        "/api/roadmap/milestone-status",
        headers=alice_headers,
        json={"weekNumber": 1, "status": "in_progress"},
    )
    assert ms_res.status_code == 200

    detail = client.get(f"/api/roadmaps/{roadmap_2_id}", headers=alice_headers)
    assert detail.status_code == 200
    d_body = detail.json()["roadmap"]
    assert d_body["completedTasks"] == 1
    assert d_body["completionPct"] == 33
    assert d_body["milestoneStatuses"]["1"] == "in_progress"
    ms_by_key = {m["milestoneKey"]: m for m in d_body["milestones"]}
    assert ms_by_key["w1-t1-v2"]["isCompleted"] is True
    assert ms_by_key["week:1"]["status"] == "in_progress"

    # 3. Direct PATCH on individual milestone syncs back to career_analyses cache
    patch_res = client.patch(
        f"/api/roadmaps/{roadmap_2_id}/milestones/w1-t2-v2",
        headers=alice_headers,
        json={"isCompleted": True},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["milestone"]["isCompleted"] is True

    alice_analysis = db_session.scalar(
        select(CareerAnalysis).join(User).where(User.email == "alice@test.io")
    )
    assert "w1-t2-v2" in alice_analysis.completed_ids_json

    # 4. Activate older roadmap (roadmap_1) -> flips is_active cleanly
    act_res = client.post(f"/api/roadmaps/{roadmap_1_id}/activate", headers=alice_headers)
    assert act_res.status_code == 200
    assert act_res.json()["roadmap"]["isActive"] is True

    db_r1 = db_session.get(CareerRoadmap, roadmap_1_id)
    db_r2 = db_session.get(CareerRoadmap, roadmap_2_id)
    assert db_r1.is_active is True
    assert db_r2.is_active is False

    # 5. Cross-user isolation checks (Bob MUST NOT access Alice's data)
    assert client.get("/api/roadmaps", headers=bob_headers).json()["roadmaps"] == []
    assert client.get("/api/assessments/history", headers=bob_headers).json()["assessments"] == []
    assert client.get(f"/api/roadmaps/{roadmap_1_id}", headers=bob_headers).status_code == 404
    assert (
        client.post(f"/api/roadmaps/{roadmap_2_id}/activate", headers=bob_headers).status_code == 404
    )
    assert (
        client.patch(
            f"/api/roadmaps/{roadmap_2_id}/milestones/w1-t1-v2",
            headers=bob_headers,
            json={"isCompleted": False},
        ).status_code
        == 404
    )

    # Confirm Alice's records remain unmodified after Bob's blocked requests
    assert (
        db_session.scalar(
            select(RoadmapMilestone).where(
                RoadmapMilestone.roadmap_id == roadmap_2_id,
                RoadmapMilestone.milestone_key == "w1-t1-v2",
            )
        ).is_completed
        is True
    )
    assert db_session.query(CareerAssessment).count() == 2


def test_alembic_0002_migration_structure_and_security_guards():
    mig_path = (
        pathlib.Path(__file__).resolve().parents[1]
        / "migrations"
        / "versions"
        / "0002_supabase_auth_history_rls.py"
    )
    spec = importlib.util.spec_from_file_location("mig_0002", mig_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    assert mod.down_revision == "0001_initial_schema"
    assert mod.revision == "0002_supabase_auth_history_rls"
    assert len(mod.ALL_PUBLIC_TABLES) == 15
    assert "career_assessments" in mod.ALL_PUBLIC_TABLES
    assert "career_roadmaps" in mod.ALL_PUBLIC_TABLES
    assert "roadmap_milestones" in mod.ALL_PUBLIC_TABLES
    assert callable(mod.upgrade)
    assert callable(mod.downgrade)

    sql_text = mig_path.read_text(encoding="utf-8")
    assert "CREATE SCHEMA IF NOT EXISTS private;" in sql_text
    assert "private.current_app_user_id()" in sql_text
    assert "ENABLE ROW LEVEL SECURITY" in sql_text
    assert "REVOKE ALL ON TABLE public.sessions FROM PUBLIC, anon, authenticated;" in sql_text
    assert "GRANT SELECT (id, uid, auth_user_id, email, full_name, auth_provider, created_at, updated_at)" in sql_text
    assert "idx_career_roadmaps_single_active" in sql_text
    assert "TO authenticated" in sql_text
    assert "(SELECT auth.uid())" in sql_text
    assert "career_profiles_id_seq" in sql_text
    assert "career_roadmaps_id_seq" in sql_text
    assert "roadmap_milestones_id_seq" in sql_text


def test_legacy_auth_endpoints_disabled_when_flag_false(client, monkeypatch):
    monkeypatch.setenv("ALLOW_LEGACY_SESSION_AUTH", "false")
    config_module.get_settings.cache_clear()
    try:
        signup_res = client.post(
            "/api/auth/signup",
            json={
                "fullName": "Disabled Legacy",
                "email": "legacy@example.com",
                "password": "StrongPassword123!",
            },
        )
        assert signup_res.status_code == 410

        login_res = client.post(
            "/api/auth/login",
            json={"email": "legacy@example.com", "password": "StrongPassword123!"},
        )
        assert login_res.status_code == 410
    finally:
        config_module.get_settings.cache_clear()

