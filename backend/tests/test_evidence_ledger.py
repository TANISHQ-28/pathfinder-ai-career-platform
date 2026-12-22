"""Phase 2.1 focused tests for the immutable skill evidence ledger."""

from __future__ import annotations

import uuid
from pathlib import Path
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, select

from app.models.entities import (
    AssessmentAttempt,
    InterviewSession,
    SkillEvidenceEvent,
    User,
    UserSkill,
)
from app.schemas.assessments import AssessmentAnswerResult, AssessmentQuestion
from app.schemas.interviews import InterviewAnswerEvaluation, InterviewQuestionItem
from app.schemas.workspace import DiagnosticProfile
from app.services.assessment_service import apply_verified_skill_update
from app.services.diagnosis_service import assess_input_completeness
from app.services.evidence_service import (
    INTERVIEW_EVIDENCE_WEIGHT,
    compute_assessment_evidence_score,
    list_user_evidence_events,
    record_assessment_evidence,
    record_interview_evidence,
)
from app.utils.json_helpers import json_dumps


def _make_user(db_session, email: str, name: str = "Learner") -> User:
    user = User(
        uid=f"test:{uuid.uuid4().hex}",
        email=email,
        full_name=name,
        auth_provider="email",
    )
    db_session.add(user)
    db_session.flush()
    return user


def _signup_user(client, email: str, full_name: str) -> dict:
    resp = client.post(
        "/api/auth/signup",
        json={"fullName": full_name, "email": email, "password": "Password123!"},
    )
    assert resp.status_code == 200 or resp.status_code == 201
    return resp.json()


def test_difficulty_aware_scoring_and_caps():
    b_norm, b_weight, b_cap = compute_assessment_evidence_score(95, "Beginner")
    assert (b_norm, b_weight, b_cap) == (70, 0.75, 70)

    b_low_norm, _, _ = compute_assessment_evidence_score(55, "Beginner")
    assert b_low_norm == 55

    i_norm, i_weight, i_cap = compute_assessment_evidence_score(84, "Intermediate")
    assert (i_norm, i_weight, i_cap) == (84, 1.0, 100)

    # Advanced weight is higher (1.15) without inflating raw percentage
    a_norm, a_weight, a_cap = compute_assessment_evidence_score(80, "Advanced")
    assert (a_norm, a_weight, a_cap) == (80, 1.15, 100)


def test_lower_difficulty_dampens_blend_and_preserves_self_reported(db_session):
    user = _make_user(db_session, "diff@example.com")
    skill = UserSkill(
        user_id=user.id,
        skill_name="SQL",
        skill_key="sql",
        self_reported_level=92,
        verified_score=None,
        verification_count=0,
        source="self",
    )
    db_session.add(skill)
    db_session.commit()

    first = apply_verified_skill_update(
        db_session,
        user_id=user.id,
        skill_name="SQL",
        new_score=85,
        difficulty="Advanced",
    )
    assert first.verified_score == 85
    assert first.self_reported_level == 92

    # Beginner quiz scoring 100% caps at 70 and blends at 25% against prior Advanced score (85):
    # 0.25 * 70 + 0.75 * 85 = 17.5 + 63.75 = 81.25 -> 81
    second = apply_verified_skill_update(
        db_session,
        user_id=user.id,
        skill_name="SQL",
        new_score=100,
        difficulty="Beginner",
        previous_max_difficulty="Advanced",
    )
    assert second.verified_score == 81
    assert second.self_reported_level == 92
    assert second.verification_count == 2


def test_assessment_evidence_ingestion_primary_and_subskill_threshold(db_session):
    user = _make_user(db_session, "subskill@example.com")
    attempt = AssessmentAttempt(
        user_id=user.id,
        topic="Backend Development",
        target_role="Backend Engineer",
        difficulty="Intermediate",
        questions_json="[]",
        score_pct=75,
        correct_count=3,
        total_questions=4,
        status="completed",
    )
    db_session.add(attempt)
    db_session.flush()

    results = [
        AssessmentAnswerResult(
            questionId="q1",
            skillTag="SQL Joins",
            type="mcq",
            userAnswer="A",
            selectedIndex=0,
            isCorrect=True,
            scoreEarned=100,
            explanation="ok",
        ),
        AssessmentAnswerResult(
            questionId="q2",
            skillTag="SQL Joins",
            type="mcq",
            userAnswer="B",
            selectedIndex=1,
            isCorrect=False,
            scoreEarned=0,
            explanation="nope",
        ),
        # Only 1 question tagged "Caching" — must NOT emit noisy sub-skill evidence
        AssessmentAnswerResult(
            questionId="q3",
            skillTag="Caching",
            type="mcq",
            userAnswer="A",
            selectedIndex=0,
            isCorrect=True,
            scoreEarned=100,
            explanation="ok",
        ),
        AssessmentAnswerResult(
            questionId="q4",
            skillTag="Backend Development",
            type="mcq",
            userAnswer="A",
            selectedIndex=0,
            isCorrect=True,
            scoreEarned=100,
            explanation="ok",
        ),
    ]

    events, qualifying = record_assessment_evidence(
        db_session,
        user=user,
        attempt=attempt,
        results=results,
        score_pct=75,
        correct_count=3,
    )
    db_session.commit()

    keys = {e.skill_key for e in events}
    assert keys == {"backend-development", "sql-joins"}
    assert "caching" not in keys

    sql_ev = next(e for e in events if e.skill_key == "sql-joins")
    assert sql_ev.raw_score == 50
    assert sql_ev.normalized_score == 50
    assert sql_ev.evidence_weight == 1.0
    assert sql_ev.sub_metrics["questionCount"] == 2
    assert sql_ev.sub_metrics["isPrimaryTopic"] is False

    # Re-calling with same attempt is strictly idempotent (zero duplicates, was_created=False)
    events_again, qualifying_again = record_assessment_evidence(
        db_session,
        user=user,
        attempt=attempt,
        results=results,
        score_pct=75,
        correct_count=3,
    )
    assert len(events_again) == 2
    assert all(q.was_created is False for q in qualifying_again)
    assert len(qualifying) == 2
    assert all(q.was_created is True for q in qualifying)
    total_rows = db_session.scalars(
        select(SkillEvidenceEvent).where(SkillEvidenceEvent.user_id == user.id)
    ).all()
    assert len(total_rows) == 2


def test_assessment_submit_route_contract_subskills_and_idempotency(client, db_session):
    auth = _signup_user(client, "assess.route@example.com", "Assess User")
    token = auth["token"]
    user = db_session.scalar(select(User).where(User.email == "assess.route@example.com"))

    # Pre-populate self-reported level on both primary topic and qualifying sub-skill
    db_session.add_all(
        [
            UserSkill(
                user_id=user.id,
                skill_name="SQL",
                skill_key="sql",
                self_reported_level=88,
                verified_score=None,
                verification_count=0,
                source="self",
            ),
            UserSkill(
                user_id=user.id,
                skill_name="Query Optimization",
                skill_key="query-optimization",
                self_reported_level=62,
                verified_score=None,
                verification_count=0,
                source="self",
            ),
        ]
    )
    questions = [
        AssessmentQuestion(
            id="q1",
            type="mcq",
            prompt="Q1",
            options=["A", "B", "C", "D"],
            correctIndex=0,
            explanation="exp",
            skillTag="Query Optimization",
        ),
        AssessmentQuestion(
            id="q2",
            type="mcq",
            prompt="Q2",
            options=["A", "B", "C", "D"],
            correctIndex=1,
            explanation="exp",
            skillTag="Query Optimization",
        ),
        AssessmentQuestion(
            id="q3",
            type="mcq",
            prompt="Q3",
            options=["A", "B", "C", "D"],
            correctIndex=2,
            explanation="exp",
            skillTag="SQL",
        ),
    ]
    attempt = AssessmentAttempt(
        user_id=user.id,
        topic="SQL",
        target_role="Backend Engineer",
        difficulty="Beginner",
        questions_json=json_dumps([q.model_dump() for q in questions]),
        total_questions=3,
        status="in_progress",
    )
    db_session.add(attempt)
    db_session.commit()
    db_session.refresh(attempt)

    payload = {
        "answers": [
            {"questionId": "q1", "selectedIndex": 0},
            {"questionId": "q2", "selectedIndex": 1},
            {"questionId": "q3", "selectedIndex": 2},
        ]
    }
    first = client.post(
        f"/api/assessments/{attempt.id}/submit",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
    )
    assert first.status_code == 200
    body = first.json()
    # Existing contract preserved verbatim
    assert set(body.keys()) == {"attempt", "verifiedSkill"}
    assert body["attempt"]["scorePct"] == 100
    # Beginner cap applied to verified score while self-reported stays untouched
    assert body["verifiedSkill"]["verifiedScore"] == 70
    assert body["verifiedSkill"]["selfReportedLevel"] == 88

    # Qualifying sub-skill updated without touching self-reported level
    qo_skill = db_session.scalar(
        select(UserSkill).where(
            UserSkill.user_id == user.id, UserSkill.skill_key == "query-optimization"
        )
    )
    assert qo_skill.verified_score == 70
    assert qo_skill.self_reported_level == 62

    # Repeated submission is idempotent: zero duplicates, score unchanged
    second = client.post(
        f"/api/assessments/{attempt.id}/submit",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
    )
    assert second.status_code == 200
    assert set(second.json().keys()) == {"attempt"}

    ev_rows = list_user_evidence_events(db_session, user_id=user.id)
    assert len(ev_rows) == 2
    assert all(e.difficulty == "Beginner" and e.evidence_weight == 0.75 for e in ev_rows)


def test_interview_evidence_weight_and_never_overwrites_verified_score(db_session):
    user = _make_user(db_session, "int.ev@example.com")
    skill = UserSkill(
        user_id=user.id,
        skill_name="SQL",
        skill_key="sql",
        self_reported_level=50,
        verified_score=82,
        verification_count=2,
        source="assessment",
    )
    db_session.add(skill)
    session_row = InterviewSession(
        user_id=user.id,
        target_role="Backend Engineer",
        focus="Technical",
        difficulty="Advanced",
        questions_json="[]",
        status="completed",
    )
    db_session.add(session_row)
    db_session.flush()

    questions = [
        InterviewQuestionItem(
            id="iq1", question="Explain indexing", competency="SQL", difficulty="Advanced"
        ),
        InterviewQuestionItem(
            id="iq2", question="Explain joins", competency="SQL", difficulty="Advanced"
        ),
        InterviewQuestionItem(
            id="iq3", question="Design a queue", competency="System Design", difficulty="Advanced"
        ),
    ]
    evals = [
        InterviewAnswerEvaluation(
            questionId="iq1",
            userAnswer="B-tree indexes speed reads.",
            correctness=40,
            clarity=50,
            relevance=60,
            depth=30,
            overallScore=40,
            feedback="Too brief.",
            suggestedStructure="Explain B-tree vs hash.",
        ),
        InterviewAnswerEvaluation(
            questionId="iq2",
            userAnswer="Inner join returns matches.",
            correctness=60,
            clarity=60,
            relevance=60,
            depth=60,
            overallScore=60,
            feedback="Basic answer.",
            suggestedStructure="Compare inner/left/cross.",
        ),
        InterviewAnswerEvaluation(
            questionId="iq3",
            userAnswer="",
            correctness=0,
            clarity=0,
            relevance=0,
            depth=0,
            overallScore=0,
            feedback="No answer.",
            suggestedStructure="Use a broker.",
        ),
    ]

    stored = record_interview_evidence(
        db_session,
        user=user,
        session_row=session_row,
        questions=questions,
        evaluations=evals,
    )
    db_session.commit()

    assert len(stored) == 2
    by_key = {e.skill_key: e for e in stored}
    assert by_key["sql"].raw_score == 50
    assert by_key["sql"].normalized_score == 50
    assert by_key["sql"].evidence_weight == INTERVIEW_EVIDENCE_WEIGHT
    assert by_key["sql"].sub_metrics["questionCount"] == 2
    assert by_key["sql"].sub_metrics["answeredCount"] == 2
    assert by_key["sql"].sub_metrics["supportingOnly"] is True
    assert by_key["system-design"].sub_metrics["answeredCount"] == 0

    # UserSkill.verified_score and self_reported_level remain completely untouched
    db_session.refresh(skill)
    assert skill.verified_score == 82
    assert skill.verification_count == 2
    assert skill.self_reported_level == 50
    # No UserSkill row created for System Design
    sys_skill = db_session.scalar(
        select(UserSkill).where(
            UserSkill.user_id == user.id, UserSkill.skill_key == "system-design"
        )
    )
    assert sys_skill is None

    # Diagnosis confidence stays capped at "medium" when zero verified assessment scores exist
    rich_profile = DiagnosticProfile(
        status="College Student",
        education="B.Tech CS",
        academicYearOrExp="Final Year",
        recentWorkSummary="Built full-stack REST APIs with PostgreSQL, Redis, Docker, and React for coursework and hackathons.",
        targetRoles=["Backend Engineer"],
        careerInterests=["Distributed Systems"],
        achievements=["Hackathon finalist"],
    )
    conf, _ = assess_input_completeness(
        rich_profile,
        user_skills=[{"skill_name": "System Design", "verified_score": None}],
        recent_assessments=[],
    )
    assert conf == "medium"


def test_interview_evaluate_route_idempotency_and_contract(client, db_session):
    auth = _signup_user(client, "int.route@example.com", "Interview User")
    token = auth["token"]
    user = db_session.scalar(select(User).where(User.email == "int.route@example.com"))

    questions = [
        InterviewQuestionItem(
            id="iq1", question="Explain ACID", competency="Databases", difficulty="Intermediate"
        ),
        InterviewQuestionItem(
            id="iq2", question="Explain REST", competency="API Design", difficulty="Intermediate"
        ),
    ]
    row = InterviewSession(
        user_id=user.id,
        target_role="Backend Engineer",
        focus="Technical",
        difficulty="Intermediate",
        questions_json=json_dumps([q.model_dump() for q in questions]),
        status="in_progress",
    )
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)

    fake_evals = [
        InterviewAnswerEvaluation(
            questionId="iq1",
            userAnswer="Atomicity, Consistency, Isolation, Durability.",
            correctness=85,
            clarity=80,
            relevance=90,
            depth=75,
            overallScore=83,
            feedback="Good summary.",
            suggestedStructure="Give an example transaction.",
        ),
        InterviewAnswerEvaluation(
            questionId="iq2",
            userAnswer="Stateless resources over HTTP.",
            correctness=75,
            clarity=70,
            relevance=80,
            depth=65,
            overallScore=73,
            feedback="Solid fundamentals.",
            suggestedStructure="Mention status codes & idempotency.",
        ),
    ]

    with patch(
        "app.api.routes.interviews.evaluate_interview_answers",
        return_value=(fake_evals, 78, ["Practice deeper database examples"]),
    ) as mock_eval:
        first = client.post(
            f"/api/interviews/{row.id}/evaluate",
            json={"answers": {"iq1": "ACID", "iq2": "REST"}},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert first.status_code == 200
        assert set(first.json().keys()) == {"session"}
        assert first.json()["session"]["status"] == "completed"
        assert first.json()["session"]["overallScore"] == 78
        assert mock_eval.call_count == 1

        # Second call returns stored session WITHOUT calling Gemini evaluator again
        second = client.post(
            f"/api/interviews/{row.id}/evaluate",
            json={"answers": {"iq1": "Different answer", "iq2": "Different"}},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert second.status_code == 200
        assert set(second.json().keys()) == {"session"}
        assert second.json()["session"]["overallScore"] == 78
        assert mock_eval.call_count == 1

    ev_rows = list_user_evidence_events(db_session, user_id=user.id)
    assert len(ev_rows) == 2
    assert {e.skill_key for e in ev_rows} == {"databases", "api-design"}
    assert all(e.evidence_weight == 0.6 and e.source_type == "interview" for e in ev_rows)


def test_evidence_and_routes_isolated_per_user(client, db_session):
    u1 = _signup_user(client, "iso.one@example.com", "User One")
    u2 = _signup_user(client, "iso.two@example.com", "User Two")
    user1 = db_session.scalar(select(User).where(User.email == "iso.one@example.com"))
    user2 = db_session.scalar(select(User).where(User.email == "iso.two@example.com"))

    attempt = AssessmentAttempt(
        user_id=user1.id,
        topic="Python",
        target_role="Backend Engineer",
        difficulty="Intermediate",
        questions_json="[]",
        total_questions=3,
        status="in_progress",
    )
    interview = InterviewSession(
        user_id=user1.id,
        target_role="Backend Engineer",
        focus="Technical",
        difficulty="Intermediate",
        questions_json="[]",
        status="in_progress",
    )
    db_session.add_all([attempt, interview])
    db_session.flush()

    db_session.add(
        SkillEvidenceEvent(
            user_id=user1.id,
            skill_key="python",
            skill_name="Python",
            source_type="assessment",
            source_id=attempt.id,
            difficulty="Intermediate",
            raw_score=80,
            normalized_score=80,
            evidence_weight=1.0,
            sub_metrics={},
        )
    )
    db_session.commit()

    # User Two cannot submit User One's assessment or evaluate User One's interview
    assert (
        client.post(
            f"/api/assessments/{attempt.id}/submit",
            json={"answers": []},
            headers={"Authorization": f"Bearer {u2['token']}"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/interviews/{interview.id}/evaluate",
            json={"answers": {}},
            headers={"Authorization": f"Bearer {u2['token']}"},
        ).status_code
        == 404
    )

    assert len(list_user_evidence_events(db_session, user_id=user1.id)) == 1
    assert list_user_evidence_events(db_session, user_id=user2.id) == []
    # Sanity check User One token still valid
    assert u1["token"]


def test_sqlite_migration_0003_upgrade_and_downgrade(tmp_path: Path, monkeypatch):
    """Verify migration 0003 upgrades/downgrades cleanly on SQLite without touching 0002.

    Note: Already-applied revision `0002` uses `op.create_unique_constraint` which SQLite
    does not support outside batch mode, so we initialize pre-0003 tables, stamp 0002,
    and run `0003_skill_evidence_events` upgrade & downgrade directly.
    """
    from sqlalchemy.exc import IntegrityError

    from app.core.config import get_settings
    from app.db.base import Base

    db_path = tmp_path / "phase21_mig.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("DIRECT_URL", db_url)

    get_settings.cache_clear()
    try:
        engine = create_engine(db_url)
        try:
            tables_pre_0003 = [
                t for name, t in Base.metadata.tables.items() if name != "skill_evidence_events"
            ]
            Base.metadata.create_all(bind=engine, tables=tables_pre_0003)
        finally:
            engine.dispose()

        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        cfg.set_main_option(
            "script_location",
            str(Path(__file__).resolve().parents[1] / "migrations"),
        )
        command.stamp(cfg, "0002_supabase_auth_history_rls")
        command.upgrade(cfg, "0003_skill_evidence_events")

        engine = create_engine(db_url)
        try:
            insp = inspect(engine)
            assert "skill_evidence_events" in insp.get_table_names()
            cols = {c["name"] for c in insp.get_columns("skill_evidence_events")}
            assert {
                "id",
                "user_id",
                "auth_user_id",
                "skill_key",
                "skill_name",
                "source_type",
                "source_id",
                "difficulty",
                "raw_score",
                "normalized_score",
                "evidence_weight",
                "sub_metrics",
                "created_at",
            }.issubset(cols)
            uq_names = {u["name"] for u in insp.get_unique_constraints("skill_evidence_events")}
            assert "uq_skill_evidence_user_source_skill" in uq_names
            idx_names = {i["name"] for i in insp.get_indexes("skill_evidence_events")}
            assert "idx_skill_evidence_user_skill_created" in idx_names
            assert "idx_skill_evidence_auth_user_id" in idx_names

            # Verify CHECK constraint & UNIQUE constraint enforce integrity in SQLite
            with engine.begin() as conn:
                conn.exec_driver_sql(
                    "INSERT INTO users (uid, email, full_name, auth_provider) "
                    "VALUES ('u:1', 'mig@example.com', 'Mig User', 'email')"
                )
                conn.exec_driver_sql(
                    "INSERT INTO skill_evidence_events "
                    "(user_id, skill_key, skill_name, source_type, source_id, difficulty, "
                    "raw_score, normalized_score, evidence_weight, sub_metrics) "
                    "VALUES (1, 'sql', 'SQL', 'assessment', 10, 'Intermediate', 80, 80, 1.0, '{}')"
                )

            bad_source_failed = False
            try:
                with engine.begin() as conn:
                    conn.exec_driver_sql(
                        "INSERT INTO skill_evidence_events "
                        "(user_id, skill_key, skill_name, source_type, source_id, difficulty, "
                        "raw_score, normalized_score, evidence_weight, sub_metrics) "
                        "VALUES (1, 'sql', 'SQL', 'forged', 11, 'Intermediate', 80, 80, 1.0, '{}')"
                    )
            except IntegrityError:
                bad_source_failed = True
            assert bad_source_failed

            dup_failed = False
            try:
                with engine.begin() as conn:
                    conn.exec_driver_sql(
                        "INSERT INTO skill_evidence_events "
                        "(user_id, skill_key, skill_name, source_type, source_id, difficulty, "
                        "raw_score, normalized_score, evidence_weight, sub_metrics) "
                        "VALUES (1, 'sql', 'SQL', 'assessment', 10, 'Intermediate', 90, 90, 1.0, '{}')"
                    )
            except IntegrityError:
                dup_failed = True
            assert dup_failed
        finally:
            engine.dispose()

        command.downgrade(cfg, "0002_supabase_auth_history_rls")
        engine = create_engine(db_url)
        try:
            insp = inspect(engine)
            assert "skill_evidence_events" not in insp.get_table_names()
        finally:
            engine.dispose()
    finally:
        get_settings.cache_clear()
