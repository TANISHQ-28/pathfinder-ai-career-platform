"""Phase 2.2A comprehensive tests for deterministic skill progression and migration 0004."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.exc import IntegrityError

from app.models.entities import SkillEvidenceEvent, User, UserSkill
from app.services.evidence_service import INTERVIEW_EVIDENCE_WEIGHT
from app.services.progression_service import (
    classify_skill_progression,
    get_user_skill_progressions,
)


def _ev(
    *,
    skill_key: str = "sql",
    skill_name: str = "SQL",
    source_type: str = "assessment",
    difficulty: str = "Intermediate",
    raw_score: int = 80,
    normalized_score: int | None = None,
    weight: float | None = None,
    days_ago: int = 0,
    ev_id: int = 1,
) -> SkillEvidenceEvent:
    if weight is None:
        if source_type == "interview":
            weight = INTERVIEW_EVIDENCE_WEIGHT
        elif difficulty == "Beginner":
            weight = 0.75
        elif difficulty == "Advanced":
            weight = 1.15
        else:
            weight = 1.0
    if normalized_score is None:
        normalized_score = min(raw_score, 70) if (source_type == "assessment" and difficulty == "Beginner") else raw_score
    return SkillEvidenceEvent(
        id=ev_id,
        user_id=1,
        skill_key=skill_key,
        skill_name=skill_name,
        source_type=source_type,
        source_id=ev_id,
        difficulty=difficulty,
        raw_score=raw_score,
        normalized_score=normalized_score,
        evidence_weight=weight,
        sub_metrics={},
        created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    )


def _make_user(db_session, email: str) -> User:
    user = User(
        uid=f"test:{uuid.uuid4().hex}",
        email=email,
        full_name="Learner",
        auth_provider="email",
    )
    db_session.add(user)
    db_session.flush()
    return user


def test_empty_evidence_and_self_reported_only_stay_unverified():
    res = classify_skill_progression(
        skill_key="docker",
        skill_name="Docker",
        events_recent_first=[],
        verified_score=None,
        self_reported_level=75,
    )
    assert res.state == "needs_verification"
    assert res.evidenceBasis == "self_only"
    assert res.weightedScore is None
    assert res.assessmentCount == 0
    assert res.interviewCount == 0
    assert res.selfReportedLevel == 75


def test_all_six_states_and_weighted_vs_assessment_metrics():
    now = datetime.now(timezone.utc)

    # 1. mastered (2 Intermediate/Advanced strong assessments)
    mastered = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Advanced", raw_score=90, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=86, days_ago=5, ev_id=1),
        ],
        now=now,
    )
    assert mastered.state == "mastered"
    assert mastered.assessmentAvg == 88
    assert mastered.maxDifficulty == "Advanced"
    assert mastered.daysSinceLastEvidence == 1

    # 2. improving (same-difficulty +15 pts)
    improving = classify_skill_progression(
        skill_key="python",
        skill_name="Python",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=80, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=65, days_ago=5, ev_id=1),
        ],
        now=now,
    )
    assert improving.state == "improving"
    assert improving.deltaPoints == 15

    # 3. steady (noise within ±9 pts)
    steady = classify_skill_progression(
        skill_key="git",
        skill_name="Git",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=76, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=70, days_ago=4, ev_id=1),
        ],
        now=now,
    )
    assert steady.state == "steady"
    assert steady.deltaPoints == 6

    # 4. declining (same-difficulty drop >= 10 pts)
    declining = classify_skill_progression(
        skill_key="react",
        skill_name="React",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=68, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=82, days_ago=5, ev_id=1),
        ],
        now=now,
    )
    assert declining.state == "declining"
    assert declining.deltaPoints == -14

    # 5. persistent_weakness (2 weak assessments in latest 3)
    weak = classify_skill_progression(
        skill_key="dsa",
        skill_name="DSA",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=45, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=55, days_ago=4, ev_id=1),
        ],
        now=now,
    )
    assert weak.state == "persistent_weakness"

    # 6. needs_verification (single low assessment cannot establish persistent_weakness)
    single_low = classify_skill_progression(
        skill_key="k8s",
        skill_name="Kubernetes",
        events_recent_first=[_ev(difficulty="Intermediate", raw_score=40, days_ago=1, ev_id=1)],
        now=now,
    )
    assert single_low.state == "needs_verification"
    assert single_low.lowSingleSignal is True

    # Verify interview weight (0.6) stays separate from assessment_only average
    mixed = classify_skill_progression(
        skill_key="api",
        skill_name="API Design",
        events_recent_first=[
            _ev(source_type="interview", difficulty="Intermediate", raw_score=50, days_ago=1, ev_id=2),
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=80, days_ago=3, ev_id=1),
        ],
        now=now,
    )
    assert mixed.assessmentAvg == 80
    assert mixed.interviewAvg == 50
    # (80*1.0 + 50*0.6) / (1.0 + 0.6) = 110 / 1.6 = 68.75 -> 69
    assert mixed.weightedScore == 69
    assert mixed.evidenceBasis == "assessment_and_interview"


def test_beginner_cap_and_difficulty_comparisons_prevent_false_mastery_or_decline():
    # Beginner-only quizzes (even raw 100%, capped at 70) can NEVER reach mastered
    beg_only = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Beginner", raw_score=100, days_ago=1, ev_id=3),
            _ev(difficulty="Beginner", raw_score=95, days_ago=3, ev_id=2),
            _ev(difficulty="Beginner", raw_score=90, days_ago=6, ev_id=1),
        ],
    )
    assert beg_only.state == "steady"
    assert beg_only.assessmentAvg == 70
    assert beg_only.maxDifficulty == "Beginner"

    # Lower-difficulty Beginner cap AFTER Advanced 85 must NOT trigger false decline
    step_down = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Beginner", raw_score=100, days_ago=1, ev_id=2),
            _ev(difficulty="Advanced", raw_score=85, days_ago=5, ev_id=1),
        ],
    )
    assert step_down.state != "declining"

    # Strict difficulty step-up (Beginner 70 -> Intermediate 62) must NOT trigger false decline
    step_up_soft = classify_skill_progression(
        skill_key="python",
        skill_name="Python",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=62, days_ago=1, ev_id=2),
            _ev(difficulty="Beginner", raw_score=70, days_ago=4, ev_id=1),
        ],
    )
    assert step_up_soft.state == "steady"

    # Strong step-up (Beginner 70 -> Intermediate 82) classifies as improving
    step_up_strong = classify_skill_progression(
        skill_key="python",
        skill_name="Python",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=82, days_ago=1, ev_id=2),
            _ev(difficulty="Beginner", raw_score=70, days_ago=4, ev_id=1),
        ],
    )
    assert step_up_strong.state == "improving"


def test_noise_suppression_ignores_small_drops_and_gains():
    small_drop = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=72, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=80, days_ago=4, ev_id=1),
        ],
    )
    assert small_drop.state == "steady"
    assert small_drop.deltaPoints == -8

    small_gain = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=81, days_ago=1, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=72, days_ago=4, ev_id=1),
        ],
    )
    assert small_gain.state == "steady"
    assert small_gain.deltaPoints == 9


def test_recent_weak_evidence_overrides_mastered_and_precedence():
    # High historical avg (>= 85) with latest assessment drop >= 10 -> declining (NOT mastered)
    dropped = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(difficulty="Intermediate", raw_score=76, days_ago=1, ev_id=3),
            _ev(difficulty="Intermediate", raw_score=95, days_ago=5, ev_id=2),
            _ev(difficulty="Intermediate", raw_score=92, days_ago=10, ev_id=1),
        ],
    )
    assert dropped.assessmentAvg == 88
    assert dropped.state == "declining"

    # Strong assessments blocked from mastered by recent weak interview (< 65%)
    weak_int = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(source_type="interview", difficulty="Intermediate", raw_score=58, days_ago=1, ev_id=3),
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=92, days_ago=3, ev_id=2),
            _ev(source_type="assessment", difficulty="Advanced", raw_score=90, days_ago=7, ev_id=1),
        ],
    )
    assert weak_int.state != "mastered"
    assert weak_int.state == "steady"

    # Persistent weakness beats declining / mastered
    pers = classify_skill_progression(
        skill_key="sql",
        skill_name="SQL",
        events_recent_first=[
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=48, days_ago=1, ev_id=4),
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=52, days_ago=2, ev_id=3),
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=95, days_ago=8, ev_id=2),
            _ev(source_type="assessment", difficulty="Intermediate", raw_score=95, days_ago=12, ev_id=1),
        ],
    )
    assert pers.state == "persistent_weakness"


def test_interview_only_never_mastered_and_supports_persistent_weakness():
    single_int = classify_skill_progression(
        skill_key="system-design",
        skill_name="System Design",
        events_recent_first=[
            _ev(source_type="interview", difficulty="Advanced", raw_score=95, days_ago=1, ev_id=1),
        ],
    )
    assert single_int.state == "needs_verification"
    assert single_int.evidenceBasis == "interview_only"

    strong_ints = classify_skill_progression(
        skill_key="system-design",
        skill_name="System Design",
        events_recent_first=[
            _ev(source_type="interview", difficulty="Advanced", raw_score=96, days_ago=1, ev_id=2),
            _ev(source_type="interview", difficulty="Intermediate", raw_score=90, days_ago=5, ev_id=1),
        ],
    )
    assert strong_ints.state == "needs_verification"
    assert strong_ints.evidenceBasis == "interview_only"

    weak_ints = classify_skill_progression(
        skill_key="system-design",
        skill_name="System Design",
        events_recent_first=[
            _ev(source_type="interview", difficulty="Intermediate", raw_score=48, days_ago=1, ev_id=2),
            _ev(source_type="interview", difficulty="Intermediate", raw_score=50, days_ago=4, ev_id=1),
        ],
    )
    assert weak_ints.state == "persistent_weakness"
    assert weak_ints.evidenceBasis == "interview_only"


def test_rolling_window_caps_at_latest_five_and_isolates_users(db_session):
    u1 = _make_user(db_session, "prog.u1@example.com")
    u2 = _make_user(db_session, "prog.u2@example.com")

    skill_u1 = UserSkill(
        user_id=u1.id,
        skill_name="SQL",
        skill_key="sql",
        self_reported_level=55,
        verified_score=88,
        verification_count=5,
        source="assessment",
    )
    skill_u1_unverified = UserSkill(
        user_id=u1.id,
        skill_name="Docker",
        skill_key="docker",
        self_reported_level=40,
        verified_score=None,
        verification_count=0,
        source="self",
    )
    db_session.add_all([skill_u1, skill_u1_unverified])
    db_session.flush()

    base_time = datetime.now(timezone.utc) - timedelta(days=20)
    # Two very old weak events outside the latest-5 window
    for idx, score in enumerate([20, 25], start=1):
        db_session.add(
            SkillEvidenceEvent(
                user_id=u1.id,
                skill_key="sql",
                skill_name="SQL",
                source_type="assessment",
                source_id=idx,
                difficulty="Intermediate",
                raw_score=score,
                normalized_score=score,
                evidence_weight=1.0,
                sub_metrics={},
                created_at=base_time + timedelta(days=idx),
            )
        )
    # Five strong recent assessments inside the rolling window
    for idx, score in enumerate([86, 88, 90, 91, 92], start=3):
        db_session.add(
            SkillEvidenceEvent(
                user_id=u1.id,
                skill_key="sql",
                skill_name="SQL",
                source_type="assessment",
                source_id=idx,
                difficulty="Intermediate",
                raw_score=score,
                normalized_score=score,
                evidence_weight=1.0,
                sub_metrics={},
                created_at=base_time + timedelta(days=idx + 5),
            )
        )
    # Supporting interview for User 1 must NEVER change UserSkill.verified_score
    db_session.add(
        SkillEvidenceEvent(
            user_id=u1.id,
            skill_key="system-design",
            skill_name="System Design",
            source_type="interview",
            source_id=100,
            difficulty="Intermediate",
            raw_score=90,
            normalized_score=90,
            evidence_weight=INTERVIEW_EVIDENCE_WEIGHT,
            sub_metrics={},
            created_at=datetime.now(timezone.utc),
        )
    )
    # User 2 has completely separate weak evidence
    db_session.add(
        SkillEvidenceEvent(
            user_id=u2.id,
            skill_key="python",
            skill_name="Python",
            source_type="assessment",
            source_id=200,
            difficulty="Intermediate",
            raw_score=40,
            normalized_score=40,
            evidence_weight=1.0,
            sub_metrics={},
            created_at=datetime.now(timezone.utc),
        )
    )
    db_session.commit()

    overview_u1 = get_user_skill_progressions(db_session, user_id=u1.id)
    by_key = {s.skillKey: s for s in overview_u1.skills}
    assert set(by_key.keys()) == {"docker", "sql", "system-design"}
    assert by_key["sql"].windowEventCount == 5
    assert by_key["sql"].state == "mastered"
    assert by_key["docker"].state == "needs_verification"
    assert by_key["system-design"].state == "needs_verification"
    assert overview_u1.summary.mastered == 1
    assert overview_u1.summary.needsVerification == 2

    # User 2 sees strictly their own Python skill
    overview_u2 = get_user_skill_progressions(db_session, user_id=u2.id)
    assert [s.skillKey for s in overview_u2.skills] == ["python"]
    assert overview_u2.skills[0].state == "needs_verification"
    assert overview_u2.skills[0].lowSingleSignal is True

    # Verify UserSkill.verified_score untouched and no UserSkill row created for interview-only skill
    db_session.refresh(skill_u1)
    assert skill_u1.verified_score == 88
    assert skill_u1.self_reported_level == 55
    assert (
        db_session.scalar(
            select(UserSkill).where(
                UserSkill.user_id == u1.id, UserSkill.skill_key == "system-design"
            )
        )
        is None
    )


def test_sqlite_migration_0004_upgrade_and_downgrade(tmp_path: Path, monkeypatch):
    """Verify migration 0004 upgrades/downgrades cleanly from a stamped 0003 SQLite DB."""
    from app.core.config import get_settings
    from app.db.base import Base

    db_path = tmp_path / "phase22a_mig.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("DIRECT_URL", db_url)

    get_settings.cache_clear()
    try:
        # Build pre-0004 tables using an isolated metadata snapshot (no adaptive columns yet)
        from sqlalchemy import MetaData, Table, Column, Integer, Text, Boolean, DateTime, ForeignKey, CheckConstraint, JSON, func

        engine = create_engine(db_url)
        try:
            tables_except_target = [
                t
                for name, t in Base.metadata.tables.items()
                if name not in ("career_roadmaps", "roadmap_milestones", "roadmap_adaptations")
            ]
            Base.metadata.create_all(bind=engine, tables=tables_except_target)

            # Create pre-0004 career_roadmaps & roadmap_milestones matching 0002/0003 exactly
            pre_meta = MetaData()
            Table(
                "users",
                pre_meta,
                Column("id", Integer, primary_key=True),
            )
            Table(
                "career_assessments",
                pre_meta,
                Column("id", Integer, primary_key=True),
            )
            Table(
                "career_roadmaps",
                pre_meta,
                Column("id", Integer, primary_key=True, autoincrement=True),
                Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                Column("auth_user_id", Text, nullable=True),
                Column("assessment_id", Integer, ForeignKey("career_assessments.id", ondelete="SET NULL"), nullable=True),
                Column("title", Text, nullable=False),
                Column("target_roles", JSON, server_default="[]", nullable=False),
                Column("analysis", JSON, nullable=False),
                Column("source", Text, server_default="diagnosis", nullable=False),
                Column("change_summary", Text, nullable=True),
                Column("is_active", Boolean, server_default="0", nullable=False),
                Column("created_at", DateTime, server_default=func.now(), nullable=False),
                Column("updated_at", DateTime, server_default=func.now(), nullable=False),
                CheckConstraint(
                    "source IN ('diagnosis', 'customization', 'mentor')",
                    name="ck_career_roadmaps_source",
                ),
            )
            pre_meta.tables["career_roadmaps"].create(bind=engine)
        finally:
            engine.dispose()

        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        cfg.set_main_option(
            "script_location",
            str(Path(__file__).resolve().parents[1] / "migrations"),
        )
        command.stamp(cfg, "0003_skill_evidence_events")
        command.upgrade(cfg, "0004_progression_and_adaptations")

        engine = create_engine(db_url)
        try:
            insp = inspect(engine)
            assert "roadmap_adaptations" in insp.get_table_names()
            rm_cols = {c["name"] for c in insp.get_columns("career_roadmaps")}
            assert {"parent_roadmap_id", "adaptation_reason"}.issubset(rm_cols)
            rm_idx = {i["name"] for i in insp.get_indexes("career_roadmaps")}
            assert "idx_career_roadmaps_parent_id" in rm_idx

            ad_cols = {c["name"] for c in insp.get_columns("roadmap_adaptations")}
            assert {
                "id",
                "user_id",
                "auth_user_id",
                "base_roadmap_id",
                "result_roadmap_id",
                "status",
                "trigger_type",
                "trigger_signature",
                "trigger_event_ids",
                "proposal",
                "used_llm",
                "created_at",
                "resolved_at",
            }.issubset(ad_cols)
            ad_uqs = {u["name"] for u in insp.get_unique_constraints("roadmap_adaptations")}
            assert "uq_roadmap_adaptation_user_base_sig" in ad_uqs

            # Verify 'adaptive' source is now accepted and duplicate signature rejected
            with engine.begin() as conn:
                conn.exec_driver_sql(
                    "INSERT INTO users (uid, email, full_name, auth_provider) "
                    "VALUES ('u:1', 'm4@example.com', 'M4 User', 'email')"
                )
                conn.exec_driver_sql(
                    "INSERT INTO career_roadmaps (user_id, title, analysis, source) "
                    "VALUES (1, 'Adaptive V2', '{}', 'adaptive')"
                )
                conn.exec_driver_sql(
                    "INSERT INTO roadmap_adaptations "
                    "(user_id, base_roadmap_id, status, trigger_type, trigger_signature) "
                    "VALUES (1, 1, 'pending', 'add_practice', 'sig-1')"
                )

            dup_sig_failed = False
            try:
                with engine.begin() as conn:
                    conn.exec_driver_sql(
                        "INSERT INTO roadmap_adaptations "
                        "(user_id, base_roadmap_id, status, trigger_type, trigger_signature) "
                        "VALUES (1, 1, 'pending', 'add_practice', 'sig-1')"
                    )
            except IntegrityError:
                dup_sig_failed = True
            assert dup_sig_failed

            bad_status_failed = False
            try:
                with engine.begin() as conn:
                    conn.exec_driver_sql(
                        "INSERT INTO roadmap_adaptations "
                        "(user_id, base_roadmap_id, status, trigger_type, trigger_signature) "
                        "VALUES (1, 1, 'bogus', 'add_practice', 'sig-2')"
                    )
            except IntegrityError:
                bad_status_failed = True
            assert bad_status_failed
        finally:
            engine.dispose()

        # Verify 'adaptive' row blocks unsafe downgrade into stricter 0003 constraint
        downgrade_blocked = False
        try:
            command.downgrade(cfg, "0003_skill_evidence_events")
        except IntegrityError:
            downgrade_blocked = True
        assert downgrade_blocked

        # Run a clean 0003 -> 0004 -> 0003 cycle on a fresh DB with pre-0004 'diagnosis' row
        clean_db = tmp_path / "phase22a_clean_rb.db"
        clean_url = f"sqlite:///{clean_db.as_posix()}"
        monkeypatch.setenv("DATABASE_URL", clean_url)
        monkeypatch.setenv("DIRECT_URL", clean_url)
        get_settings.cache_clear()
        engine = create_engine(clean_url)
        try:
            Base.metadata.create_all(bind=engine, tables=tables_except_target)
            pre_meta.tables["career_roadmaps"].create(bind=engine)
        finally:
            engine.dispose()
        command.stamp(cfg, "0003_skill_evidence_events")
        command.upgrade(cfg, "0004_progression_and_adaptations")
        engine = create_engine(clean_url)
        try:
            with engine.begin() as conn:
                conn.exec_driver_sql(
                    "INSERT INTO users (uid, email, full_name, auth_provider) "
                    "VALUES ('u:2', 'rb@example.com', 'RB User', 'email')"
                )
                conn.exec_driver_sql(
                    "INSERT INTO career_roadmaps (user_id, title, analysis, source) "
                    "VALUES (1, 'Diag V1', '{}', 'diagnosis')"
                )
        finally:
            engine.dispose()
        command.downgrade(cfg, "0003_skill_evidence_events")
        engine = create_engine(clean_url)
        try:
            insp = inspect(engine)
            assert "roadmap_adaptations" not in insp.get_table_names()
            rm_cols_after = {c["name"] for c in insp.get_columns("career_roadmaps")}
            assert "parent_roadmap_id" not in rm_cols_after
            assert "adaptation_reason" not in rm_cols_after
        finally:
            engine.dispose()
    finally:
        get_settings.cache_clear()
