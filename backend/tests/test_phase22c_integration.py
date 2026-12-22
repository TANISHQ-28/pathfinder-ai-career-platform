"""Phase 2.2C focused integration tests: mentor snapshots, diagnosis context, progress, hooks."""

from __future__ import annotations

import json
import types
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import select

from app.models.entities import (
    AssessmentAttempt,
    CareerAnalysis,
    CareerProfile,
    CareerRoadmap,
    InterviewSession,
    RoadmapAdaptation,
    RoadmapMilestone,
    SkillEvidenceEvent,
    User,
    UserSkill,
)
from app.schemas.assessments import AssessmentQuestion
from app.schemas.diagnosis import PortfolioProject, ProjectMilestone, RoadmapTask, RoadmapWeek
from app.schemas.interviews import InterviewAnswerEvaluation, InterviewQuestionItem
from app.schemas.mentor import MentorTurnInput
from app.schemas.roadmap import RoadmapUpdatePayload
from app.schemas.workspace import DiagnosticProfile
from app.services.diagnosis_service import generate_career_diagnosis
from app.services.evidence_service import INTERVIEW_EVIDENCE_WEIGHT
from app.services.mentor_service import stream_mentor_reply
from app.services.progress_service import get_progress_dashboard
from app.utils.json_helpers import json_dumps


def _signup(client, email: str, name: str = "Learner") -> dict:
    resp = client.post(
        "/api/auth/signup",
        json={"fullName": name, "email": email, "password": "Password123!"},
    )
    assert resp.status_code in (200, 201)
    return resp.json()


def _base_analysis() -> dict:
    return {
        "momentumAudit": {
            "headline": "Backend Plan",
            "summary": "Build SQL and APIs.",
            "whatWorked": ["Python"],
            "whatStalled": ["SQL"],
            "honestVerdict": "Focus on fundamentals.",
        },
        "studyApproach": {
            "strategyName": "Build-First",
            "coreShift": "Practice daily.",
            "weeklySplit": "60/40",
            "actionRules": [{"title": "Ship", "detail": "Commit code"}],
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
                }
            ],
        },
        "roadmap": [
            {
                "weekNumber": 1,
                "title": "Week 1 Core",
                "focusArea": "SQL",
                "milestoneOutcome": "Write joins",
                "estimatedHours": 6,
                "tasks": [
                    {
                        "id": "w1-t1",
                        "title": "Original Completed Task",
                        "detail": "Do not overwrite this completed task.",
                        "estimatedHours": 3,
                        "category": "Learn",
                    },
                    {
                        "id": "w1-t2",
                        "title": "Incomplete SQL Task",
                        "detail": "Practice joins.",
                        "estimatedHours": 3,
                        "category": "Practice",
                    },
                ],
            },
            {
                "weekNumber": 2,
                "title": "Week 2 APIs",
                "focusArea": "FastAPI",
                "milestoneOutcome": "Ship API",
                "estimatedHours": 6,
                "tasks": [
                    {
                        "id": "w2-t1",
                        "title": "Build API Route",
                        "detail": "CRUD route.",
                        "estimatedHours": 6,
                        "category": "Build",
                    }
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
                    {"id": "p1-m1", "text": "Original Project Milestone"},
                    {"id": "p1-m2", "text": "Deploy service"},
                ],
                "portfolioPitch": "Solid API.",
            }
        ],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }


def _seed_roadmap(db_session, user: User, completed_ids: set[str], ts_map: dict[str, datetime]) -> CareerRoadmap:
    data = _base_analysis()
    db_session.add(CareerProfile(user_id=user.id, weekly_hours=6))
    db_session.add(
        CareerAnalysis(
            user_id=user.id,
            analysis_json=json_dumps(data),
            completed_ids_json=json_dumps(sorted(completed_ids)),
            milestone_statuses_json=json_dumps({}),
        )
    )
    rm = CareerRoadmap(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        title="Backend Plan V1",
        target_roles=["Backend Engineer"],
        analysis=data,
        source="diagnosis",
        is_active=True,
    )
    db_session.add(rm)
    db_session.flush()
    now = datetime.now(timezone.utc)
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
                status="in_progress" if any(t["id"] in completed_ids for t in w["tasks"]) else "not_started",
                is_completed=False,
            )
        )
        for t in w["tasks"]:
            is_done = t["id"] in completed_ids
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
    for ms in data["projects"][0]["milestones"]:
        is_done = ms["id"] in completed_ids
        db_session.add(
            RoadmapMilestone(
                roadmap_id=rm.id,
                user_id=user.id,
                auth_user_id=user.auth_user_id,
                week_number=None,
                milestone_key=ms["id"],
                milestone_type="project_milestone",
                title=ms["text"],
                detail="Task API",
                category="Project",
                status="completed" if is_done else "not_started",
                is_completed=is_done,
                completed_at=ts_map.get(ms["id"], now) if is_done else None,
            )
        )
    db_session.commit()
    db_session.refresh(rm)
    return rm


class _FakeChunk:
    def __init__(self, text: str):
        self.text = text


class _FakeClient:
    def __init__(self, reply: str):
        self._reply = reply
        self.models = types.SimpleNamespace(
            generate_content_stream=lambda **_kwargs: [_FakeChunk(self._reply)]
        )


def test_mentor_explicit_update_creates_snapshot_lineage_and_preserves_completed(client, db_session):
    auth = _signup(client, "mentor.snap@example.com")
    user = db_session.scalar(select(User).where(User.email == "mentor.snap@example.com"))
    orig_task_ts = datetime(2026, 10, 5, 8, 15, 0, tzinfo=timezone.utc)
    orig_proj_ts = datetime(2026, 10, 6, 11, 45, 0, tzinfo=timezone.utc)
    base_rm = _seed_roadmap(
        db_session,
        user,
        completed_ids={"w1-t1", "p1-m1"},
        ts_map={"w1-t1": orig_task_ts, "p1-m1": orig_proj_ts},
    )

    # 1. Ordinary mentor chat does NOT create a new roadmap snapshot
    ordinary_events = list(
        stream_mentor_reply(
            db=db_session,
            user_id=user.id,
            messages=[MentorTurnInput(role="user", content="How should I practice SQL joins?")],
            profile=DiagnosticProfile(targetRoles=["Backend Engineer"], weeklyHours=6),
            analysis=base_rm.analysis,
            completed_task_ids=["w1-t1", "p1-m1"],
            persona="senior",
            voice_mode=False,
            client=_FakeClient("Try writing 5 join queries on sample tables."),
        )
    )
    assert any('"done": true' in e for e in ordinary_events)
    assert (
        len(db_session.scalars(select(CareerRoadmap).where(CareerRoadmap.user_id == user.id)).all())
        == 1
    )

    # 2. Explicit mentor roadmap update creates linked v2 snapshot & locks completed milestones
    # Intentionally mutate w1-t1 and drop p1-m1 in fake LLM response to prove lock enforcement
    fake_update = RoadmapUpdatePayload(
        changeSummary="Shifted Week 1-2 toward deeper SQL practice",
        roadmap=[
            RoadmapWeek(
                weekNumber=1,
                title="Week 1 Core",
                focusArea="SQL",
                milestoneOutcome="Master joins",
                estimatedHours=6,
                tasks=[
                    RoadmapTask(
                        id="w1-t1",
                        title="ALTERED BY LLM",
                        detail="Should be restored verbatim!",
                        estimatedHours=1,
                        category="Build",
                    ),
                    RoadmapTask(
                        id="w1-t2",
                        title="Updated SQL Drill",
                        detail="Deep join drills.",
                        estimatedHours=3,
                        category="Practice",
                    ),
                ],
            ),
            RoadmapWeek(
                weekNumber=2,
                title="Week 2 APIs",
                focusArea="FastAPI",
                milestoneOutcome="Ship API",
                estimatedHours=6,
                tasks=[
                    RoadmapTask(
                        id="w2-t1",
                        title="Build API Route",
                        detail="CRUD route.",
                        estimatedHours=6,
                        category="Build",
                    )
                ],
            ),
        ],
        projects=[
            PortfolioProject(
                id="proj-1",
                title="Task API",
                tagline="REST service",
                problemStatement="Manage tasks",
                skillGapsClosed=["SQL"],
                techStack=["FastAPI", "PostgreSQL"],
                milestones=[ProjectMilestone(id="p1-m2", text="Deploy service")],
                portfolioPitch="Solid API.",
            )
        ],
    )

    with patch(
        "app.services.mentor_service.regenerate_roadmap_and_projects",
        return_value=fake_update,
    ):
        sse_events = list(
            stream_mentor_reply(
                db=db_session,
                user_id=user.id,
                messages=[MentorTurnInput(role="user", content="Please update my roadmap with more SQL practice")],
                profile=DiagnosticProfile(targetRoles=["Backend Engineer"], weeklyHours=6),
                analysis=base_rm.analysis,
                completed_task_ids=["w1-t1", "p1-m1"],
                persona="senior",
                voice_mode=False,
                client=_FakeClient("Updating your roadmap now."),
            )
        )

    update_msgs = [
        json.loads(e.removeprefix("data: ").strip())
        for e in sse_events
        if "roadmapUpdate" in e
    ]
    assert len(update_msgs) == 1
    new_rm_id = update_msgs[0]["roadmapUpdate"]["roadmapId"]
    assert new_rm_id != base_rm.id

    new_rm = db_session.get(CareerRoadmap, new_rm_id)
    assert new_rm.source == "mentor"
    assert new_rm.parent_roadmap_id == base_rm.id
    assert new_rm.is_active is True

    db_session.refresh(base_rm)
    assert base_rm.is_active is False
    assert base_rm.source == "diagnosis"

    by_key = {
        m.milestone_key: m
        for m in db_session.scalars(
            select(RoadmapMilestone).where(RoadmapMilestone.roadmap_id == new_rm_id)
        ).all()
    }
    assert by_key["w1-t1"].title == "Original Completed Task"
    assert by_key["w1-t1"].estimated_hours == 3
    assert by_key["w1-t1"].is_completed is True
    assert by_key["w1-t1"].completed_at.replace(tzinfo=timezone.utc) == orig_task_ts
    assert by_key["p1-m1"].title == "Original Project Milestone"
    assert by_key["p1-m1"].is_completed is True
    assert by_key["p1-m1"].completed_at.replace(tzinfo=timezone.utc) == orig_proj_ts
    assert by_key["w1-t2"].title == "Updated SQL Drill"


def test_diagnosis_separates_verified_and_supporting_evidence():
    captured: dict = {}

    def _fake_gen(**kwargs):
        captured["contents"] = kwargs["contents"]
        from app.schemas.diagnosis import CareerAnalysisPayload

        return CareerAnalysisPayload.model_validate(_base_analysis())

    rich_profile = DiagnosticProfile(
        status="College Student",
        education="B.Tech CS",
        academicYearOrExp="Final Year",
        recentWorkSummary="Built REST APIs with Python, FastAPI, PostgreSQL, and Docker for university projects.",
        targetRoles=["Backend Engineer"],
        careerInterests=["Backend"],
        achievements=["Hackathon finalist"],
    )

    with patch("app.services.diagnosis_service.generate_structured_json", side_effect=_fake_gen):
        result = generate_career_diagnosis(
            rich_profile,
            user_skills=[{"skill_name": "Python", "self_reported_level": 80, "verified_score": None}],
            recent_assessments=[],
            interview_summaries=[
                {"focus": "Technical", "difficulty": "Advanced", "overall_score": 92}
            ],
            skill_progressions=[
                {
                    "skillName": "System Design",
                    "state": "needs_verification",
                    "evidenceBasis": "interview_only",
                    "assessmentAvg": None,
                    "interviewAvg": 92,
                }
            ],
        )

    prompt = captured["contents"]
    assert "Supporting Interview Evidence (non-verifying" in prompt
    assert "Read-Only Skill Progression Summary" in prompt
    assert "never treat interview-only evidence as verified mastery" in prompt
    # Zero quiz-verified assessments -> confidence MUST stay capped at "medium"
    assert result.guidanceConfidence == "medium"


def test_progress_analytics_distinguishes_assessment_interview_and_weighted(db_session):
    def _new_user(email: str) -> User:
        u = User(uid=f"test:{email}", email=email, full_name="U", auth_provider="email")
        db_session.add(u)
        db_session.flush()
        return u

    # 1. Assessment-only user
    u_a = _new_user("prog.a@example.com")
    db_session.add(
        UserSkill(user_id=u_a.id, skill_name="SQL", skill_key="sql", verified_score=80, verification_count=1, source="assessment")
    )
    db_session.add(
        AssessmentAttempt(
            user_id=u_a.id, topic="SQL", target_role="BE", difficulty="Intermediate",
            questions_json="[]", score_pct=80, correct_count=4, total_questions=5, status="completed",
        )
    )
    db_session.add(
        SkillEvidenceEvent(
            user_id=u_a.id, skill_key="sql", skill_name="SQL", source_type="assessment",
            source_id=1, difficulty="Intermediate", raw_score=80, normalized_score=80,
            evidence_weight=1.0, sub_metrics={},
        )
    )
    db_session.commit()
    p_a = get_progress_dashboard(db_session, u_a.id)
    assert p_a.assessmentAveragePct == 80
    assert p_a.interviewAveragePct is None
    assert p_a.skillsVerifiedCount == 1
    assert p_a.interviewCompetencyCount == 0
    assert p_a.supportingEvidenceWeightedAvg == 80

    # 2. Interview-only user (NOT presented as verified assessment proficiency!)
    u_i = _new_user("prog.i@example.com")
    db_session.add(
        InterviewSession(
            user_id=u_i.id, target_role="BE", focus="Technical", difficulty="Intermediate",
            questions_json="[]", overall_score=85, status="completed",
        )
    )
    db_session.add(
        SkillEvidenceEvent(
            user_id=u_i.id, skill_key="api-design", skill_name="API Design", source_type="interview",
            source_id=1, difficulty="Intermediate", raw_score=85, normalized_score=85,
            evidence_weight=INTERVIEW_EVIDENCE_WEIGHT, sub_metrics={},
        )
    )
    db_session.commit()
    p_i = get_progress_dashboard(db_session, u_i.id)
    assert p_i.assessmentAveragePct is None
    assert p_i.skillsVerifiedCount == 0
    assert p_i.interviewAveragePct == 85
    assert p_i.interviewCompetencyCount == 1
    assert p_i.supportingEvidenceWeightedAvg == 85

    # 3. Combined user: assessment, interview, and weighted avg all distinct & accurate
    u_c = _new_user("prog.c@example.com")
    db_session.add(
        UserSkill(user_id=u_c.id, skill_name="SQL", skill_key="sql", verified_score=80, verification_count=1, source="assessment")
    )
    db_session.add(
        AssessmentAttempt(
            user_id=u_c.id, topic="SQL", target_role="BE", difficulty="Intermediate",
            questions_json="[]", score_pct=80, correct_count=4, total_questions=5, status="completed",
        )
    )
    db_session.add(
        InterviewSession(
            user_id=u_c.id, target_role="BE", focus="Technical", difficulty="Intermediate",
            questions_json="[]", overall_score=50, status="completed",
        )
    )
    db_session.add_all(
        [
            SkillEvidenceEvent(
                user_id=u_c.id, skill_key="sql", skill_name="SQL", source_type="assessment",
                source_id=1, difficulty="Intermediate", raw_score=80, normalized_score=80,
                evidence_weight=1.0, sub_metrics={},
            ),
            SkillEvidenceEvent(
                user_id=u_c.id, skill_key="sql", skill_name="SQL", source_type="interview",
                source_id=1, difficulty="Intermediate", raw_score=50, normalized_score=50,
                evidence_weight=INTERVIEW_EVIDENCE_WEIGHT, sub_metrics={},
            ),
        ]
    )
    db_session.commit()
    p_c = get_progress_dashboard(db_session, u_c.id)
    assert p_c.assessmentAveragePct == 80
    assert p_c.interviewAveragePct == 50
    # (80*1.0 + 50*0.6) / 1.6 = 68.75 -> 69
    assert p_c.supportingEvidenceWeightedAvg == 69
    assert p_c.skillsVerifiedCount == 1
    assert p_c.interviewCompetencyCount == 1
    # User isolation: u_a does not see u_c's interview stats
    assert get_progress_dashboard(db_session, u_a.id).interviewCompetencyCount == 0


def test_non_fatal_hooks_on_assessment_and_interview_submissions(client, db_session):
    auth = _signup(client, "hooks@example.com")
    headers = {"Authorization": f"Bearer {auth['token']}"}
    user = db_session.scalar(select(User).where(User.email == "hooks@example.com"))
    base_rm = _seed_roadmap(db_session, user, completed_ids={"w1-t1"}, ts_map={})

    # Seed one prior weak SQL assessment so the next weak submission triggers a pending proposal
    db_session.add(
        SkillEvidenceEvent(
            user_id=user.id, skill_key="sql", skill_name="SQL", source_type="assessment",
            source_id=999, difficulty="Intermediate", raw_score=45, normalized_score=45,
            evidence_weight=1.0, sub_metrics={},
            created_at=datetime.now(timezone.utc) - timedelta(days=3),
        )
    )
    q = AssessmentQuestion(
        id="q1", type="mcq", prompt="SQL?", options=["A", "B", "C", "D"],
        correctIndex=0, explanation="exp", skillTag="SQL",
    )
    attempt1 = AssessmentAttempt(
        user_id=user.id, topic="SQL", target_role="BE", difficulty="Intermediate",
        questions_json=json_dumps([q.model_dump()]), total_questions=1, status="in_progress",
    )
    attempt2 = AssessmentAttempt(
        user_id=user.id, topic="SQL", target_role="BE", difficulty="Intermediate",
        questions_json=json_dumps([q.model_dump()]), total_questions=1, status="in_progress",
    )
    iv_q = InterviewQuestionItem(id="iq1", question="Explain SQL", competency="SQL", difficulty="Intermediate")
    interview = InterviewSession(
        user_id=user.id, target_role="BE", focus="Technical", difficulty="Intermediate",
        questions_json=json_dumps([iv_q.model_dump()]), status="in_progress",
    )
    db_session.add_all([attempt1, attempt2, interview])
    db_session.commit()

    # 1. Assessment succeeds even if adaptive evaluation hook raises
    with patch(
        "app.api.routes.assessments.evaluate_and_propose_adaptation",
        side_effect=RuntimeError("Eval boom"),
    ):
        r_fail = client.post(
            f"/api/assessments/{attempt1.id}/submit",
            json={"answers": [{"questionId": "q1", "selectedIndex": 2}]},
            headers=headers,
        )
    assert r_fail.status_code == 200
    assert r_fail.json()["attempt"]["status"] == "completed"
    assert r_fail.json()["attempt"]["scorePct"] == 0

    # 2. Assessment triggers pending proposal (NEVER auto-applied; active roadmap stays v1)
    r_ok = client.post(
        f"/api/assessments/{attempt2.id}/submit",
        json={"answers": [{"questionId": "q1", "selectedIndex": 3}]},
        headers=headers,
    )
    assert r_ok.status_code == 200
    pending = db_session.scalars(
        select(RoadmapAdaptation).where(
            RoadmapAdaptation.user_id == user.id,
            RoadmapAdaptation.status == "pending",
        )
    ).all()
    assert len(pending) == 1
    db_session.refresh(base_rm)
    assert base_rm.is_active is True  # NEVER auto-applied!

    # 3. Duplicate submission stays idempotent and creates no extra proposals
    r_dup = client.post(
        f"/api/assessments/{attempt2.id}/submit",
        json={"answers": [{"questionId": "q1", "selectedIndex": 0}]},
        headers=headers,
    )
    assert r_dup.status_code == 200
    assert (
        len(
            db_session.scalars(
                select(RoadmapAdaptation).where(RoadmapAdaptation.user_id == user.id)
            ).all()
        )
        == 1
    )

    # 4. Interview succeeds even if adaptive evaluation hook raises
    fake_eval = [
        InterviewAnswerEvaluation(
            questionId="iq1", userAnswer="Joins combine rows.", correctness=60, clarity=60,
            relevance=60, depth=50, overallScore=58, feedback="ok", suggestedStructure="outline",
        )
    ]
    with (
        patch("app.api.routes.interviews.evaluate_interview_answers", return_value=(fake_eval, 58, ["Drill"])),
        patch("app.api.routes.interviews.evaluate_and_propose_adaptation", side_effect=RuntimeError("Eval boom")),
    ):
        r_iv = client.post(
            f"/api/interviews/{interview.id}/evaluate",
            json={"answers": {"iq1": "Joins combine rows."}},
            headers=headers,
        )
    assert r_iv.status_code == 200
    assert r_iv.json()["session"]["status"] == "completed"
