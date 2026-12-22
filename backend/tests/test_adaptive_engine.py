"""Phase 2.2B comprehensive tests for adaptive recommendation engine, lineage, and API routes."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import select

from app.models.entities import (
    CareerAnalysis,
    CareerProfile,
    CareerRoadmap,
    RoadmapAdaptation,
    RoadmapMilestone,
    SkillEvidenceEvent,
    User,
    UserSkill,
)
from app.services.adaptive_service import _TaskPolishPayload, _PolishedTaskItem
from app.services.evidence_service import INTERVIEW_EVIDENCE_WEIGHT
from app.utils.json_helpers import json_dumps


def _signup(client, email: str, name: str = "Learner") -> dict:
    resp = client.post(
        "/api/auth/signup",
        json={"fullName": name, "email": email, "password": "Password123!"},
    )
    assert resp.status_code in (200, 201)
    return resp.json()


def _sample_analysis() -> dict:
    return {
        "momentumAudit": {
            "headline": "Backend Developer Plan",
            "summary": "Focus on SQL and APIs.",
            "whatWorked": ["Python"],
            "whatStalled": ["SQL joins"],
            "honestVerdict": "Build hands-on backend depth.",
        },
        "studyApproach": {
            "strategyName": "Build-First",
            "coreShift": "Practice daily.",
            "weeklySplit": "60/40",
            "actionRules": [{"title": "Ship", "detail": "Commit daily"}],
        },
        "recommendedPaths": [
            {
                "title": "Backend Engineer",
                "fitSummary": "Strong match.",
                "keyDifferentiator": "APIs",
                "readinessTimeline": "6 weeks",
            }
        ],
        "skills": {
            "existing": [{"name": "Python", "currentLevel": "Solid", "evidence": "Quiz"}],
            "missing": [
                {
                    "name": "SQL",
                    "priority": "Core",
                    "whyItMatters": "Data layer",
                    "estimatedWeeks": "2 weeks",
                },
                {
                    "name": "React",
                    "priority": "Core",
                    "whyItMatters": "UI layer",
                    "estimatedWeeks": "2 weeks",
                },
            ],
        },
        "roadmap": [
            {
                "weekNumber": 1,
                "title": "Foundations & SQL",
                "focusArea": "SQL & Python",
                "milestoneOutcome": "Write SQL joins",
                "estimatedHours": 8,
                "tasks": [
                    {
                        "id": "w1-t1",
                        "title": "Learn Python Basics",
                        "detail": "Review Python fundamentals and loops.",
                        "estimatedHours": 4,
                        "category": "Learn",
                    },
                    {
                        "id": "w1-t2",
                        "title": "Practice SQL Joins",
                        "detail": "Write inner and left joins.",
                        "estimatedHours": 4,
                        "category": "Practice",
                    },
                ],
            },
            {
                "weekNumber": 2,
                "title": "APIs & React",
                "focusArea": "React & REST",
                "milestoneOutcome": "Build API client",
                "estimatedHours": 8,
                "tasks": [
                    {
                        "id": "w2-t1",
                        "title": "Build React Dashboard",
                        "detail": "Create basic React views.",
                        "estimatedHours": 5,
                        "category": "Build",
                    },
                    {
                        "id": "w2-t2",
                        "title": "Ship Docker Demo",
                        "detail": "Containerize service.",
                        "estimatedHours": 3,
                        "category": "Ship",
                    },
                ],
            },
        ],
        "projects": [
            {
                "id": "proj-1",
                "title": "Task API",
                "tagline": "REST service",
                "problemStatement": "Manage tasks",
                "skillGapsClosed": ["SQL"],
                "techStack": ["FastAPI", "PostgreSQL"],
                "milestones": [
                    {"id": "p1-m1", "text": "Schema ready"},
                    {"id": "p1-m2", "text": "CRUD endpoints"},
                ],
                "portfolioPitch": "Solid backend API.",
            }
        ],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }


def _seed_user_roadmap(
    db_session,
    user: User,
    *,
    analysis: dict | None = None,
    weekly_hours: int = 8,
    completed_task_ids: set[str] | None = None,
    completed_at_map: dict[str, datetime] | None = None,
) -> CareerRoadmap:
    data = analysis or _sample_analysis()
    done = completed_task_ids or set()
    ts_map = completed_at_map or {}
    now = datetime.now(timezone.utc)

    profile = db_session.scalar(select(CareerProfile).where(CareerProfile.user_id == user.id))
    if not profile:
        profile = CareerProfile(user_id=user.id, weekly_hours=weekly_hours)
        db_session.add(profile)
    else:
        profile.weekly_hours = weekly_hours

    ca = CareerAnalysis(
        user_id=user.id,
        analysis_json=json_dumps(data),
        completed_ids_json=json_dumps(sorted(done)),
        milestone_statuses_json="{}",
    )
    db_session.add(ca)

    rm = CareerRoadmap(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        title="Backend Roadmap V1",
        target_roles=["Backend Engineer"],
        analysis=data,
        source="diagnosis",
        is_active=True,
    )
    db_session.add(rm)
    db_session.flush()

    for w in data["roadmap"]:
        wn = w["weekNumber"]
        db_session.add(
            RoadmapMilestone(
                roadmap_id=rm.id,
                user_id=user.id,
                auth_user_id=user.auth_user_id,
                week_number=wn,
                milestone_key=f"week:{wn}",
                milestone_type="week",
                title=w["title"],
                detail=w["milestoneOutcome"],
                category=w["focusArea"],
                estimated_hours=w["estimatedHours"],
                status="in_progress" if any(t["id"] in done for t in w["tasks"]) else "not_started",
                is_completed=False,
            )
        )
        for t in w["tasks"]:
            is_done = t["id"] in done
            db_session.add(
                RoadmapMilestone(
                    roadmap_id=rm.id,
                    user_id=user.id,
                    auth_user_id=user.auth_user_id,
                    week_number=wn,
                    milestone_key=t["id"],
                    milestone_type="task",
                    title=t["title"],
                    detail=t["detail"],
                    category=t["category"],
                    estimated_hours=t["estimatedHours"],
                    status="completed" if is_done else "not_started",
                    is_completed=is_done,
                    completed_at=ts_map.get(t["id"], now) if is_done else None,
                )
            )
    for p in data.get("projects") or []:
        for ms in p.get("milestones") or []:
            is_done = ms["id"] in done
            db_session.add(
                RoadmapMilestone(
                    roadmap_id=rm.id,
                    user_id=user.id,
                    auth_user_id=user.auth_user_id,
                    week_number=None,
                    milestone_key=ms["id"],
                    milestone_type="project_milestone",
                    title=ms["text"],
                    detail=p["title"],
                    category="Project",
                    status="completed" if is_done else "not_started",
                    is_completed=is_done,
                    completed_at=ts_map.get(ms["id"], now) if is_done else None,
                )
            )
    db_session.commit()
    db_session.refresh(rm)
    return rm


def _add_ev(
    db_session,
    user: User,
    *,
    skill_key: str,
    skill_name: str,
    score: int,
    source_type: str = "assessment",
    difficulty: str = "Intermediate",
    source_id: int,
    days_ago: int = 1,
    sub_metrics: dict | None = None,
) -> SkillEvidenceEvent:
    weight = INTERVIEW_EVIDENCE_WEIGHT if source_type == "interview" else (
        0.75 if difficulty == "Beginner" else 1.15 if difficulty == "Advanced" else 1.0
    )
    norm = min(score, 70) if (source_type == "assessment" and difficulty == "Beginner") else score
    ev = SkillEvidenceEvent(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        skill_key=skill_key,
        skill_name=skill_name,
        source_type=source_type,
        source_id=source_id,
        difficulty=difficulty,
        raw_score=score,
        normalized_score=norm,
        evidence_weight=weight,
        sub_metrics=sub_metrics or {},
        created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    )
    db_session.add(ev)
    db_session.flush()
    return ev


def test_noop_suppression_without_roadmap_or_actionable_evidence(client, db_session):
    auth = _signup(client, "noop@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "noop@example.com"))

    # No active roadmap
    r0 = client.post("/api/adaptive/evaluate", headers=headers)
    assert r0.status_code == 200
    assert r0.json()["created"] is False
    assert r0.json()["recommendation"] is None

    # Active roadmap + self-reported-only skill + single low quiz -> NO proposal
    _seed_user_roadmap(db_session, user)
    db_session.add(
        UserSkill(
            user_id=user.id,
            skill_name="Docker",
            skill_key="docker",
            self_reported_level=40,
            source="self",
        )
    )
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=40, source_id=1)
    db_session.commit()

    r1 = client.post("/api/adaptive/evaluate", headers=headers)
    assert r1.status_code == 200
    assert r1.json()["created"] is False
    assert r1.json()["recommendation"] is None


def test_all_six_trigger_categories(client, db_session):
    # 1. add_practice (single persistent weakness, 1 week already >=35% so no repace)
    a1 = _signup(client, "trig.prac@example.com")
    h1 = {"Authorization": f"Bearer {a1['token']}"}
    u1 = db_session.scalar(select(User).where(User.email == "trig.prac@example.com"))
    _seed_user_roadmap(db_session, u1, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, u1, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=3)
    _add_ev(db_session, u1, skill_key="sql", skill_name="SQL", score=50, source_id=2, days_ago=1)
    db_session.commit()
    p1 = client.post("/api/adaptive/evaluate", headers=h1).json()
    assert p1["created"] is True
    assert p1["recommendation"]["triggerType"] == "add_practice"
    assert p1["recommendation"]["proposal"]["addedTasks"][0]["skillKey"] == "sql"

    # 2. advance_topic (mastered skill w/ incomplete foundational Learn task, no weak skills)
    a2 = _signup(client, "trig.adv@example.com")
    h2 = {"Authorization": f"Bearer {a2['token']}"}
    u2 = db_session.scalar(select(User).where(User.email == "trig.adv@example.com"))
    _seed_user_roadmap(db_session, u2, completed_task_ids={"w1-t2", "w2-t1"})
    _add_ev(db_session, u2, skill_key="python", skill_name="Python", score=92, source_id=1, days_ago=5)
    _add_ev(db_session, u2, skill_key="python", skill_name="Python", score=90, source_id=2, days_ago=1)
    db_session.commit()
    p2 = client.post("/api/adaptive/evaluate", headers=h2).json()
    assert p2["created"] is True
    assert p2["recommendation"]["triggerType"] == "advance_topic"
    assert p2["recommendation"]["proposal"]["modifiedTasks"][0]["id"] == "w1-t1"

    # 3. add_revision (declining assessment trend, no repace)
    a3 = _signup(client, "trig.rev@example.com")
    h3 = {"Authorization": f"Bearer {a3['token']}"}
    u3 = db_session.scalar(select(User).where(User.email == "trig.rev@example.com"))
    _seed_user_roadmap(db_session, u3, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, u3, skill_key="sql", skill_name="SQL", score=86, source_id=1, days_ago=6)
    _add_ev(db_session, u3, skill_key="sql", skill_name="SQL", score=68, source_id=2, days_ago=1)
    db_session.commit()
    p3 = client.post("/api/adaptive/evaluate", headers=h3).json()
    assert p3["created"] is True
    assert p3["recommendation"]["triggerType"] == "add_revision"

    # 4. deprioritize (mastered >=2 assessments w/ non-foundational task + declining gap -> mixed w/ deprioritize)
    a4 = _signup(client, "trig.dep@example.com")
    h4 = {"Authorization": f"Bearer {a4['token']}"}
    u4 = db_session.scalar(select(User).where(User.email == "trig.dep@example.com"))
    custom = _sample_analysis()
    custom["roadmap"][0]["tasks"][0]["category"] = "Build"
    custom["roadmap"][0]["tasks"][0]["title"] = "Build Python CLI"
    custom["roadmap"][0]["tasks"][0]["detail"] = "Create a Python utility script."
    _seed_user_roadmap(db_session, u4, analysis=custom, completed_task_ids={"w2-t1"})
    _add_ev(db_session, u4, skill_key="python", skill_name="Python", score=92, source_id=1, days_ago=5)
    _add_ev(db_session, u4, skill_key="python", skill_name="Python", score=90, source_id=2, days_ago=2)
    _add_ev(db_session, u4, skill_key="sql", skill_name="SQL", score=86, source_id=3, days_ago=5)
    _add_ev(db_session, u4, skill_key="sql", skill_name="SQL", score=68, source_id=4, days_ago=1)
    db_session.commit()
    p4 = client.post("/api/adaptive/evaluate", headers=h4).json()
    assert p4["created"] is True
    assert p4["recommendation"]["triggerType"] == "mixed"
    assert "deprioritize" in p4["recommendation"]["proposal"]["triggerTypes"]
    assert "add_revision" in p4["recommendation"]["proposal"]["triggerTypes"]

    # 5. repace (stalled consecutive weeks on >=7-day-old roadmap w/ recent evidence; steady skill triggers no other rule)
    a5 = _signup(client, "trig.rep@example.com")
    h5 = {"Authorization": f"Bearer {a5['token']}"}
    u5 = db_session.scalar(select(User).where(User.email == "trig.rep@example.com"))
    rm5 = _seed_user_roadmap(db_session, u5, completed_task_ids=set())
    rm5.created_at = datetime.now(timezone.utc) - timedelta(days=10)
    _add_ev(db_session, u5, skill_key="sql", skill_name="SQL", score=72, source_id=1, days_ago=2)
    _add_ev(db_session, u5, skill_key="sql", skill_name="SQL", score=74, source_id=2, days_ago=1)
    db_session.commit()
    p5 = client.post("/api/adaptive/evaluate", headers=h5).json()
    assert p5["created"] is True
    assert p5["recommendation"]["triggerType"] == "repace"

    # 6. interview clarity/depth gap triggers add_revision
    a6 = _signup(client, "trig.int@example.com")
    h6 = {"Authorization": f"Bearer {a6['token']}"}
    u6 = db_session.scalar(select(User).where(User.email == "trig.int@example.com"))
    _seed_user_roadmap(db_session, u6, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, u6, skill_key="sql", skill_name="SQL", score=80, source_id=1, days_ago=3)
    _add_ev(
        db_session,
        u6,
        skill_key="sql",
        skill_name="SQL",
        score=65,
        source_type="interview",
        source_id=2,
        days_ago=1,
        sub_metrics={"avgCorrectness": 80, "avgClarity": 50, "avgDepth": 55},
    )
    db_session.commit()
    p6 = client.post("/api/adaptive/evaluate", headers=h6).json()
    assert p6["created"] is True
    assert p6["recommendation"]["triggerType"] == "add_revision"


def test_dedup_single_pending_supersede_and_dismiss_cooldown(client, db_session):
    auth = _signup(client, "dedup@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "dedup@example.com"))
    _seed_user_roadmap(db_session, user, completed_task_ids={"w1-t1", "w2-t1"})

    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=3)
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=50, source_id=2, days_ago=1)
    db_session.commit()

    first = client.post("/api/adaptive/evaluate", headers=headers).json()
    assert first["created"] is True
    first_id = first["recommendation"]["id"]

    # Repeated evaluate with identical evidence -> deduplicated, NOT recreated
    dup = client.post("/api/adaptive/evaluate", headers=headers).json()
    assert dup["created"] is False
    assert dup["recommendation"]["id"] == first_id

    # New evidence creates a stronger proposal -> older pending becomes 'superseded'
    _add_ev(db_session, user, skill_key="react", skill_name="React", score=40, source_id=3, days_ago=2)
    _add_ev(db_session, user, skill_key="react", skill_name="React", score=42, source_id=4, days_ago=0)
    db_session.commit()

    second = client.post("/api/adaptive/evaluate", headers=headers).json()
    assert second["created"] is True
    second_id = second["recommendation"]["id"]
    assert second_id != first_id

    old_row = db_session.get(RoadmapAdaptation, first_id)
    assert old_row.status == "superseded"

    # Applying superseded proposal returns 409
    assert (
        client.post(f"/api/adaptive/recommendations/{first_id}/apply", headers=headers).status_code
        == 409
    )

    # Only 1 pending recommendation visible
    listed = client.get("/api/adaptive/recommendations", headers=headers).json()
    assert [r["id"] for r in listed["recommendations"]] == [second_id]

    # Dismissing prevents re-trigger until strictly newer evidence arrives
    dis = client.post(f"/api/adaptive/recommendations/{second_id}/dismiss", headers=headers)
    assert dis.status_code == 200
    assert dis.json()["recommendation"]["status"] == "dismissed"

    # Applying or re-dismissing dismissed proposal returns 409
    assert (
        client.post(f"/api/adaptive/recommendations/{second_id}/apply", headers=headers).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/adaptive/recommendations/{second_id}/dismiss", headers=headers
        ).status_code
        == 409
    )

    blocked = client.post("/api/adaptive/evaluate", headers=headers).json()
    assert blocked["created"] is False

    # Add brand-new evidence for SQL -> cooldown lifts, fresh proposal created
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=38, source_id=5, days_ago=0)
    db_session.commit()
    after_new = client.post("/api/adaptive/evaluate", headers=headers).json()
    assert after_new["created"] is True
    assert after_new["recommendation"]["id"] != second_id


def test_apply_preserves_completed_milestones_timestamps_lineage_and_budget(client, db_session):
    auth = _signup(client, "apply@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "apply@example.com"))

    orig_ts_task = datetime(2026, 11, 15, 9, 30, 0, tzinfo=timezone.utc)
    orig_ts_proj = datetime(2026, 11, 16, 14, 0, 0, tzinfo=timezone.utc)
    base_rm = _seed_user_roadmap(
        db_session,
        user,
        weekly_hours=6,
        completed_task_ids={"w1-t1", "p1-m1"},
        completed_at_map={"w1-t1": orig_ts_task, "p1-m1": orig_ts_proj},
    )
    base_ms_ids = {
        m.id
        for m in db_session.scalars(
            select(RoadmapMilestone).where(RoadmapMilestone.roadmap_id == base_rm.id)
        ).all()
    }
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=3)
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=48, source_id=2, days_ago=1)
    db_session.commit()

    eval_body = client.post("/api/adaptive/evaluate", headers=headers).json()
    ad_id = eval_body["recommendation"]["id"]

    # Gemini must NOT be called during default apply
    with patch("app.services.adaptive_service.generate_structured_json") as mock_llm:
        applied = client.post(
            f"/api/adaptive/recommendations/{ad_id}/apply",
            headers=headers,
        )
        assert applied.status_code == 200
        assert mock_llm.call_count == 0

    body = applied.json()
    new_rm_id = body["roadmapId"]
    assert new_rm_id != base_rm.id
    assert body["usedLlm"] is False
    assert body["fallbackUsed"] is False
    assert body["recommendation"]["status"] == "applied"
    assert body["recommendation"]["resultRoadmapId"] == new_rm_id

    # Double application returns 409
    assert (
        client.post(f"/api/adaptive/recommendations/{ad_id}/apply", headers=headers).status_code
        == 409
    )

    # Verify new roadmap rows have fresh PKs, preserve completed content & EXACT completed_at
    new_rm = db_session.get(CareerRoadmap, new_rm_id)
    assert new_rm.source == "adaptive"
    assert new_rm.parent_roadmap_id == base_rm.id
    assert new_rm.is_active is True
    assert new_rm.adaptation_reason is not None

    # Base roadmap v1 remains untouched (only deactivated)
    db_session.refresh(base_rm)
    assert base_rm.is_active is False
    assert base_rm.source == "diagnosis"
    assert len(base_rm.analysis["roadmap"][0]["tasks"]) == 2

    new_milestones = list(
        db_session.scalars(
            select(RoadmapMilestone).where(RoadmapMilestone.roadmap_id == new_rm_id)
        ).all()
    )
    assert not ({m.id for m in new_milestones} & base_ms_ids)
    by_key = {m.milestone_key: m for m in new_milestones}

    # Exact completed milestone data & timestamps preserved
    assert by_key["w1-t1"].is_completed is True
    assert by_key["w1-t1"].status == "completed"
    assert by_key["w1-t1"].week_number == 1
    assert by_key["w1-t1"].title == "Learn Python Basics"
    assert by_key["w1-t1"].estimated_hours == 4
    assert by_key["w1-t1"].completed_at.replace(tzinfo=timezone.utc) == orig_ts_task

    assert by_key["p1-m1"].is_completed is True
    assert by_key["p1-m1"].completed_at.replace(tzinfo=timezone.utc) == orig_ts_proj

    # Mutable tasks obey weekly budget cap without touching locked w1-t1
    w1_new = new_rm.analysis["roadmap"][0]
    w1_tasks = w1_new["tasks"]
    locked_w1 = next(t for t in w1_tasks if t["id"] == "w1-t1")
    assert locked_w1["estimatedHours"] == 4
    assert w1_new["estimatedHours"] <= max(len(w1_tasks), round(6 * 1.25))

    # Lineage & existing /api/roadmaps compatibility
    lineage_resp = client.get(f"/api/adaptive/roadmaps/{new_rm_id}/lineage", headers=headers)
    assert lineage_resp.status_code == 200
    chain = lineage_resp.json()["lineage"]
    assert [n["id"] for n in chain] == [base_rm.id, new_rm_id]
    assert chain[1]["parentRoadmapId"] == base_rm.id
    assert chain[1]["source"] == "adaptive"

    rm_list = client.get("/api/roadmaps", headers=headers).json()["roadmaps"]
    active_summary = next(r for r in rm_list if r["id"] == new_rm_id)
    assert active_summary["source"] == "adaptive"
    assert active_summary["parentRoadmapId"] == base_rm.id
    assert active_summary["adaptationReason"] is not None


def test_stale_base_roadmap_and_rollback_on_failure(client, db_session):
    auth = _signup(client, "stale@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "stale@example.com"))
    base_rm = _seed_user_roadmap(db_session, user, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=2)
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=42, source_id=2, days_ago=1)
    db_session.commit()

    ad_id = client.post("/api/adaptive/evaluate", headers=headers).json()["recommendation"]["id"]

    # Simulate failure during cache sync -> entire transaction rolls back cleanly
    with patch(
        "app.services.adaptive_service.sync_career_analyses_cache",
        side_effect=RuntimeError("Simulated DB failure"),
    ):
        failed = False
        try:
            client.post(f"/api/adaptive/recommendations/{ad_id}/apply", headers=headers)
        except RuntimeError:
            failed = True
        assert failed

    db_session.expire_all()
    assert db_session.get(RoadmapAdaptation, ad_id).status == "pending"
    assert (
        len(
            db_session.scalars(
                select(CareerRoadmap).where(CareerRoadmap.user_id == user.id)
            ).all()
        )
        == 1
    )

    # Replace active roadmap -> proposal becomes stale and returns 409
    base_rm_fresh = db_session.get(CareerRoadmap, base_rm.id)
    base_rm_fresh.is_active = False
    new_active = CareerRoadmap(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        title="New V2",
        analysis=_sample_analysis(),
        source="customization",
        is_active=True,
    )
    db_session.add(new_active)
    db_session.commit()

    stale_resp = client.post(f"/api/adaptive/recommendations/{ad_id}/apply", headers=headers)
    assert stale_resp.status_code == 409


def test_optional_gemini_polish_max_one_call_and_fallback(client, db_session):
    auth = _signup(client, "polish@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "polish@example.com"))
    _seed_user_roadmap(db_session, user, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=2)
    _add_ev(db_session, user, skill_key="sql", skill_name="SQL", score=40, source_id=2, days_ago=1)
    db_session.commit()

    ad_id = client.post("/api/adaptive/evaluate", headers=headers).json()["recommendation"]["id"]
    added_id = client.get("/api/adaptive/recommendations", headers=headers).json()["recommendations"][0]["proposal"]["addedTasks"][0]["id"]

    # Case 1: Gemini enabled succeeds (exactly 1 call, locked task untouched even if LLM returns it)
    fake_payload = _TaskPolishPayload(
        tasks=[
            _PolishedTaskItem(
                taskId=added_id,
                title="Focused SQL Joins Clinic",
                detail="Work through 5 real join scenarios and verify outputs.",
            ),
            _PolishedTaskItem(
                taskId="w1-t1",
                title="HIJACKED COMPLETED TASK",
                detail="Should never overwrite completed milestone.",
            ),
        ]
    )
    with patch(
        "app.services.adaptive_service.generate_structured_json",
        return_value=fake_payload,
    ) as mock_llm:
        ok = client.post(
            f"/api/adaptive/recommendations/{ad_id}/apply",
            json={"useAiPolish": True},
            headers=headers,
        )
        assert ok.status_code == 200
        assert mock_llm.call_count == 1
        assert ok.json()["usedLlm"] is True
        assert ok.json()["fallbackUsed"] is False
        rm_id = ok.json()["roadmapId"]
        ms_rows = {
            m.milestone_key: m
            for m in db_session.scalars(
                select(RoadmapMilestone).where(RoadmapMilestone.roadmap_id == rm_id)
            ).all()
        }
        assert ms_rows[added_id].title == "Focused SQL Joins Clinic"
        assert ms_rows["w1-t1"].title == "Learn Python Basics"

    # Case 2: Gemini failure gracefully falls back to deterministic output
    auth2 = _signup(client, "fallback@example.com")
    h2 = {"Authorization": f"Bearer {auth2['token']}"}
    u2 = db_session.scalar(select(User).where(User.email == "fallback@example.com"))
    _seed_user_roadmap(u2_db := db_session, u2, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(u2_db, u2, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=2)
    _add_ev(u2_db, u2, skill_key="sql", skill_name="SQL", score=40, source_id=2, days_ago=1)
    u2_db.commit()
    ad2_id = client.post("/api/adaptive/evaluate", headers=h2).json()["recommendation"]["id"]

    with patch(
        "app.services.adaptive_service.generate_structured_json",
        side_effect=RuntimeError("Gemini rate limit"),
    ) as mock_fail:
        fb = client.post(
            f"/api/adaptive/recommendations/{ad2_id}/apply",
            json={"useAiPolish": True},
            headers=h2,
        )
        assert fb.status_code == 200
        assert mock_fail.call_count == 1
        assert fb.json()["usedLlm"] is False
        assert fb.json()["fallbackUsed"] is True


def test_adaptive_endpoints_user_isolation(client, db_session):
    a1 = _signup(client, "iso.a1@example.com")
    a2 = _signup(client, "iso.a2@example.com")
    h1 = {"Authorization": f"Bearer {a1['token']}"}
    h2 = {"Authorization": f"Bearer {a2['token']}"}
    u1 = db_session.scalar(select(User).where(User.email == "iso.a1@example.com"))
    rm1 = _seed_user_roadmap(db_session, u1, completed_task_ids={"w1-t1", "w2-t1"})
    _add_ev(db_session, u1, skill_key="sql", skill_name="SQL", score=45, source_id=1, days_ago=2)
    _add_ev(db_session, u1, skill_key="sql", skill_name="SQL", score=42, source_id=2, days_ago=1)
    db_session.commit()

    ad_id = client.post("/api/adaptive/evaluate", headers=h1).json()["recommendation"]["id"]

    # User 2 cannot list, apply, dismiss, or view lineage of User 1's resources
    assert client.get("/api/adaptive/recommendations", headers=h2).json()["recommendations"] == []
    assert client.get("/api/adaptive/skills", headers=h2).json()["skills"] == []
    assert (
        client.post(f"/api/adaptive/recommendations/{ad_id}/apply", headers=h2).status_code == 404
    )
    assert (
        client.post(f"/api/adaptive/recommendations/{ad_id}/dismiss", headers=h2).status_code == 404
    )
    assert client.get(f"/api/adaptive/roadmaps/{rm1.id}/lineage", headers=h2).status_code == 404
