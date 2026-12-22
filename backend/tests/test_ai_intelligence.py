"""Unit tests for Phase 1 AI intelligence enhancement, grounding, and guardrails."""

from __future__ import annotations

from app.schemas.diagnosis import CareerAnalysisPayload, CareerAnalysisResponse
from app.schemas.workspace import DiagnosticProfile
from app.services import diagnosis_service
from app.services.diagnosis_service import (
    assess_input_completeness,
    generate_career_diagnosis,
    validate_and_normalize_analysis,
)


def _legacy_payload_dict() -> dict:
    """Minimal legacy payload with NONE of the new Phase 1 optional fields."""
    return {
        "momentumAudit": {
            "headline": "Backend momentum",
            "summary": "Good start.",
            "whatWorked": ["Built Python scripts"],
            "whatStalled": ["No deployed API"],
            "honestVerdict": "Ship one small API.",
        },
        "studyApproach": {
            "strategyName": "Build-First",
            "coreShift": "Shift from videos to projects.",
            "weeklySplit": "60% build / 40% learn",
            "actionRules": [{"title": "Ship weekly", "detail": "Finish one task per week."}],
        },
        "recommendedPaths": [
            {
                "title": "Backend Engineer",
                "fitSummary": "Matches Python + SQL.",
                "keyDifferentiator": "API design",
                "readinessTimeline": "6–8 weeks",
            },
            {
                "title": "Data Engineer",
                "fitSummary": "Matches SQL.",
                "keyDifferentiator": "ETL pipelines",
                "readinessTimeline": "8–10 weeks",
            },
            {
                "title": "QA Automation Engineer",
                "fitSummary": "Matches Python.",
                "keyDifferentiator": "Test suites",
                "readinessTimeline": "6 weeks",
            },
            {
                "title": "DevOps Engineer",
                "fitSummary": "Extra path that should be trimmed.",
                "keyDifferentiator": "CI/CD",
                "readinessTimeline": "12 weeks",
            },
        ],
        "skills": {
            "existing": [
                {"name": "Python", "currentLevel": "Intermediate", "evidence": "CLI scripts"},
                {"name": "SQL", "currentLevel": "Strong", "evidence": "Coursework"},
            ],
            "missing": [
                {
                    "name": "Docker",
                    "priority": "Supporting",
                    "whyItMatters": "Packaging apps.",
                    "estimatedWeeks": "1 week",
                },
                {
                    "name": "python",  # Duplicate of existing skill (case-insensitive)
                    "priority": "Core",
                    "whyItMatters": "Duplicate.",
                    "estimatedWeeks": "2 weeks",
                },
                {
                    "name": "FastAPI",
                    "priority": "Core",
                    "whyItMatters": "Build APIs.",
                    "estimatedWeeks": "2 weeks",
                },
                {
                    "name": "PostgreSQL Indexing",
                    "priority": "High",
                    "whyItMatters": "Query performance.",
                    "estimatedWeeks": "1 week",
                },
            ],
        },
        "roadmap": [
            {
                "weekNumber": 2,
                "title": "Database Depth",
                "focusArea": "SQL",
                "milestoneOutcome": "Indexed queries",
                "estimatedHours": 20,
                "tasks": [
                    {
                        "id": "dup-id",
                        "title": "Task A",
                        "detail": "Practice indexing",
                        "estimatedHours": 10,
                        "category": "Practice",
                    },
                    {
                        "id": "dup-id",
                        "title": "Task B",
                        "detail": "Benchmark queries",
                        "estimatedHours": 10,
                        "category": "Build",
                    },
                ],
            },
            {
                "weekNumber": 1,
                "title": "API Foundations",
                "focusArea": "APIs",
                "milestoneOutcome": "Ship CRUD endpoints",
                "estimatedHours": 18,
                "tasks": [
                    {
                        "id": "w1-t1",
                        "title": "Build FastAPI routes",
                        "detail": "Create REST endpoints",
                        "estimatedHours": 12,
                        "category": "Build",
                    },
                    {
                        "id": "w1-t2",
                        "title": "Write pytest tests",
                        "detail": "Verify endpoints",
                        "estimatedHours": 6,
                        "category": "Practice",
                    },
                ],
            },
        ],
        "projects": [
            {
                "id": "proj-1",
                "title": "Task Tracker API",
                "tagline": "REST API with Postgres",
                "problemStatement": "Demonstrate backend skills",
                "skillGapsClosed": ["FastAPI"],
                "techStack": ["Python", "FastAPI", "PostgreSQL"],
                "milestones": [{"id": "p1-m1", "text": "Schema"}, {"id": "p1-m1", "text": "Tests"}],
                "portfolioPitch": "Shipped backend API.",
            }
        ],
    }


def test_legacy_saved_analysis_remains_valid():
    raw = _legacy_payload_dict()
    raw["generatedAt"] = "2026-12-20T00:00:00Z"
    parsed = CareerAnalysisResponse.model_validate(raw)
    assert parsed.primaryDirection is None
    assert parsed.guidanceConfidence is None
    assert len(parsed.recommendedPaths) == 4


def test_input_completeness_confidence_calibration():
    sparse = DiagnosticProfile(targetRoles=["Backend Engineer"], recentWorkSummary="Just starting out")
    conf_low, lim_low = assess_input_completeness(sparse)
    assert conf_low == "low"
    assert len(lim_low) >= 2

    rich = DiagnosticProfile(
        targetRoles=["Backend Engineer"],
        recentWorkSummary=(
            "Built a FastAPI REST service connected to SQLite with CRUD routes, JWT auth tests, "
            "and automated pytest coverage for a university software engineering project."
        ),
        education="B.Tech Computer Science",
        academicYearOrExp="3rd Year",
        careerInterests=["Backend APIs", "Databases"],
        achievements=["Won campus hackathon"],
    )
    conf_high, _ = assess_input_completeness(
        rich,
        user_skills=[{"skill_name": "Python", "verified_score": 82, "self_reported_level": 70}],
        recent_assessments=[{"topic": "Python", "difficulty": "Intermediate", "score_pct": 82}],
    )
    assert conf_high == "high"


def test_validate_and_normalize_enforces_focus_dedup_hours_and_confidence():
    payload = CareerAnalysisPayload.model_validate(_legacy_payload_dict())
    payload.guidanceConfidence = "high"  # Overclaimed by mock model

    normalized = validate_and_normalize_analysis(
        payload,
        weeks_count=4,
        weekly_hours=6,
        confidence="low",
        deterministic_limitations=["No resume uploaded."],
    )

    # 1. Capped to 1 primary + at most 2 alternatives
    assert len(normalized.recommendedPaths) == 3
    assert normalized.recommendedPaths[0].roleRank == "primary"
    assert normalized.recommendedPaths[1].roleRank == "alternative"
    assert normalized.recommendedPaths[2].roleRank == "alternative"
    assert normalized.primaryDirection == "Backend Engineer"

    # 2. Missing skills deduplicated against existing & sorted Core -> High -> Supporting
    missing_names = [s.name for s in normalized.skills.missing]
    assert "python" not in [n.lower() for n in missing_names]
    assert [s.priority for s in normalized.skills.missing] == ["Core", "High", "Supporting"]

    # 3. Weeks sorted, unique IDs, hours realistically scaled to <= 1.25 * 6 = 8 hrs
    assert [w.weekNumber for w in normalized.roadmap] == [1, 2]
    all_task_ids = [t.id for w in normalized.roadmap for t in w.tasks]
    assert len(all_task_ids) == len(set(all_task_ids))
    for w in normalized.roadmap:
        assert w.estimatedHours == sum(t.estimatedHours for t in w.tasks)
        assert w.estimatedHours <= 8

    # 4. Project milestone IDs deduplicated
    ms_ids = [m.id for p in normalized.projects for m in p.milestones]
    assert len(ms_ids) == len(set(ms_ids))

    # 5. Confidence capped to deterministic level + immediate next action populated
    assert normalized.guidanceConfidence == "low"
    assert "No resume uploaded." in (normalized.inputLimitations or [])
    assert normalized.nextImmediateAction is not None


def test_generate_diagnosis_prompt_includes_full_profile_and_verified_skills(monkeypatch):
    captured: dict = {}

    def fake_generate(*, contents, system_instruction, response_model, client=None):
        captured["contents"] = contents
        captured["system_instruction"] = system_instruction
        return CareerAnalysisPayload.model_validate(_legacy_payload_dict())

    monkeypatch.setattr(diagnosis_service, "generate_structured_json", fake_generate)

    profile = DiagnosticProfile(
        status="College Student",
        education="B.Tech CS",
        academicYearOrExp="Final Year",
        careerInterests=["Distributed Systems", "APIs"],
        achievements=["Published CLI tool"],
        recentWorkSummary="Built REST services using Python and SQL.",
        targetRoles=["Backend Engineer"],
        weeklyHours=8,
        timelineWeeks=4,
    )
    res = generate_career_diagnosis(
        profile,
        user_skills=[
            {"skill_name": "Python", "self_reported_level": 70, "verified_score": 84},
            {"skill_name": "SQL", "self_reported_level": 50, "verified_score": None},
        ],
        recent_assessments=[{"topic": "Python", "difficulty": "Intermediate", "score_pct": 84}],
    )

    assert "B.Tech CS" in captured["contents"]
    assert "Distributed Systems" in captured["contents"]
    assert "Published CLI tool" in captured["contents"]
    assert "quiz-verified: 84%" in captured["contents"]
    assert "self-reported only: 50%" in captured["contents"]
    assert "never make unsupported" in captured["system_instruction"].lower()
    assert res.primaryDirection == "Backend Engineer"
    assert len(res.recommendedPaths) == 3


def test_analyze_rejects_incomplete_input(client):
    signup = client.post(
        "/api/auth/signup",
        json={"fullName": "Incomplete Test", "email": "incomplete@example.com", "password": "SafePassword123!"},
    )
    headers = {"Authorization": f"Bearer {signup.json()['token']}"}

    # Missing targetRoles -> 400
    r1 = client.post(
        "/api/analyze",
        headers=headers,
        json={"profile": {"targetRoles": [], "recentWorkSummary": "Some background text here."}},
    )
    assert r1.status_code == 400

    # Missing background summary & resume -> 400
    r2 = client.post(
        "/api/analyze",
        headers=headers,
        json={"profile": {"targetRoles": ["Backend Engineer"], "recentWorkSummary": "   "}},
    )
    assert r2.status_code == 400


def test_zero_verified_skills_caps_confidence_at_medium():
    rich_unverified = DiagnosticProfile(
        targetRoles=["Backend Engineer"],
        recentWorkSummary=(
            "Built a FastAPI REST service connected to SQLite with CRUD routes, JWT auth tests, "
            "and automated pytest coverage for a university software engineering project."
        ),
        education="B.Tech Computer Science",
        academicYearOrExp="3rd Year",
        careerInterests=["Backend APIs", "Databases"],
        achievements=["Won campus hackathon"],
    )
    # Without verified skills/assessments, raw score >= 5 must still cap at "medium"
    conf_no_verified, lims = assess_input_completeness(
        rich_unverified,
        user_skills=[{"skill_name": "Python", "verified_score": None, "self_reported_level": 80}],
        recent_assessments=[],
    )
    assert conf_no_verified == "medium"
    assert any("no skill assessments" in item.lower() for item in lims)

    # Even if model overclaims "high", normalization enforces the "medium" cap
    payload = CareerAnalysisPayload.model_validate(_legacy_payload_dict())
    payload.guidanceConfidence = "high"
    normalized = validate_and_normalize_analysis(
        payload,
        weeks_count=4,
        weekly_hours=8,
        confidence=conf_no_verified,
        deterministic_limitations=lims,
    )
    assert normalized.guidanceConfidence == "medium"


def test_low_confidence_preserved_and_verified_evidence_keeps_high():
    sparse = DiagnosticProfile(targetRoles=["Backend Engineer"], recentWorkSummary="Just started")
    conf_low, _ = assess_input_completeness(sparse)
    assert conf_low == "low"

    rich = DiagnosticProfile(
        targetRoles=["Backend Engineer"],
        recentWorkSummary=(
            "Built and deployed a FastAPI service backed by PostgreSQL with automated tests, "
            "migrations, and structured error handling for a capstone project."
        ),
        education="B.Tech Computer Science",
        academicYearOrExp="Final Year",
        careerInterests=["Backend APIs", "Databases"],
        achievements=["Shipped capstone app"],
    )
    conf_verified, _ = assess_input_completeness(
        rich,
        user_skills=[{"skill_name": "Python", "verified_score": 85, "self_reported_level": 75}],
        recent_assessments=[{"topic": "Python", "difficulty": "Intermediate", "score_pct": 85}],
    )
    assert conf_verified == "high"


def test_input_limitations_deduplicates_exact_and_near_duplicates_preserving_distinct():
    deterministic = [
        "No resume/notes file was uploaded, so undetected skills may be missing.",
        "No skill assessments have been completed yet; current skill levels rely on self-reported input.",
    ]
    model_notes = [
        # Exact duplicate (case/punctuation variation)
        "No resume/notes file was uploaded so undetected skills may be missing",
        # Near-duplicate paraphrases observed in live Gemini output
        "No resume or notes file uploaded; undetected skills may be missing.",
        "No formal skill assessments completed; current skill levels rely on self-reported input.",
        # Distinct meaningful limitations (must be preserved)
        "Target roles span both Backend and Data Engineering; narrowing focus could speed progress.",
        "Weekly availability may fluctuate during university exam periods.",
    ]
    payload = CareerAnalysisPayload.model_validate(_legacy_payload_dict())
    payload.inputLimitations = model_notes

    normalized = validate_and_normalize_analysis(
        payload,
        weeks_count=4,
        weekly_hours=8,
        confidence="medium",
        deterministic_limitations=deterministic,
    )
    result = normalized.inputLimitations or []

    # Deterministic notes kept first and authoritative
    assert result[0] == deterministic[0]
    assert result[1] == deterministic[1]
    # Paraphrases dropped
    assert not any("No resume or notes file uploaded" in item for item in result)
    assert not any("No formal skill assessments completed" in item for item in result)
    # Distinct meaningful notes preserved
    assert any("Backend and Data Engineering" in item for item in result)
    assert any("exam periods" in item for item in result)
    assert len(result) == 4


def test_normalized_response_contract_backward_compatible():
    payload = CareerAnalysisPayload.model_validate(_legacy_payload_dict())
    normalized = validate_and_normalize_analysis(
        payload,
        weeks_count=4,
        weekly_hours=8,
        confidence="medium",
        deterministic_limitations=["No resume/notes file was uploaded, so undetected skills may be missing."],
    )
    dumped = normalized.model_dump()
    for required_key in (
        "momentumAudit",
        "studyApproach",
        "recommendedPaths",
        "skills",
        "roadmap",
        "projects",
        "primaryDirection",
        "guidanceConfidence",
        "inputLimitations",
        "nextImmediateAction",
    ):
        assert required_key in dumped

