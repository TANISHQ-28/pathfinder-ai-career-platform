"""Contract parity tests for GET /api/progress and GET /api/careers."""

from __future__ import annotations


def _signup_user(client, name: str, email: str) -> dict[str, str]:
    res = client.post(
        "/api/auth/signup",
        json={"fullName": name, "email": email, "password": "SafePassword123!"},
    )
    assert res.status_code == 201
    token = res.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_progress_endpoint_returns_top_level_summary_with_real_metrics(client):
    headers_a = _signup_user(client, "Contract Alice", "contract.alice@example.com")
    headers_b = _signup_user(client, "Contract Bob", "contract.bob@example.com")

    # Add a skill for Alice so metrics reflect real stored data
    skill_res = client.put(
        "/api/skills",
        headers=headers_a,
        json={"skillName": "SQL", "selfReportedLevel": 70, "source": "self"},
    )
    assert skill_res.status_code == 200

    res_a = client.get("/api/progress", headers=headers_a)
    assert res_a.status_code == 200
    body_a = res_a.json()

    # FastAPI returns ProgressDashboardSummary fields at the top level (no `progress` wrapper)
    assert "progress" not in body_a
    for field in (
        "overallReadinessScore",
        "roadmapCompletionPct",
        "completedMilestones",
        "inProgressMilestones",
        "totalMilestones",
        "completedTasks",
        "totalTasks",
        "projectsCompleted",
        "projectsInProgress",
        "projectsTotal",
        "assessmentAttemptsCount",
        "skillsTotal",
        "skillsVerifiedCount",
        "skillDistribution",
        "interviewSessionsCount",
        "history",
        "recentActivity",
    ):
        assert field in body_a

    assert body_a["skillsTotal"] == 1
    assert isinstance(body_a["skillDistribution"], list)
    assert isinstance(body_a["history"], list)
    assert isinstance(body_a["recentActivity"], list)

    # Bob must not see Alice's skill metrics
    res_b = client.get("/api/progress", headers=headers_b)
    assert res_b.status_code == 200
    assert res_b.json()["skillsTotal"] == 0


def test_careers_endpoint_returns_both_primary_role_keys_for_compatibility(client):
    headers = _signup_user(client, "Career Tester", "career.tester@example.com")

    # Set primary role
    set_res = client.post(
        "/api/careers/primary",
        headers=headers,
        json={"roleTitle": "Backend Engineer"},
    )
    assert set_res.status_code == 200

    res = client.get("/api/careers", headers=headers)
    assert res.status_code == 200
    body = res.json()

    assert isinstance(body.get("roles"), list)
    assert len(body["roles"]) > 0
    assert isinstance(body.get("skills"), list)
    assert body.get("primaryRole") == "Backend Engineer"
    assert body.get("primaryCareerRole") == "Backend Engineer"

    # Legacy frontend alias `{ title }` must also work
    alias_res = client.post(
        "/api/careers/primary",
        headers=headers,
        json={"title": "Data Scientist"},
    )
    assert alias_res.status_code == 200
    after = client.get("/api/careers", headers=headers).json()
    assert after.get("primaryRole") == "Data Scientist"
    assert after.get("primaryCareerRole") == "Data Scientist"
