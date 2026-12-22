"""Skill verification separation, deterministic MCQ grading, and user isolation tests."""

from __future__ import annotations

from app.models.entities import User
from app.schemas.assessments import AssessmentAnswerInput, AssessmentQuestion
from app.services.assessment_service import (
    apply_verified_skill_update,
    grade_assessment_submission,
)


def test_deterministic_mcq_grading():
    questions = [
        AssessmentQuestion(
            id="q1",
            type="mcq",
            prompt="What does SQL stand for?",
            options=["Structured Query Language", "Simple Queue List", "System Query Log", "None"],
            correctIndex=0,
            explanation="SQL is Structured Query Language.",
            skillTag="SQL",
        ),
        AssessmentQuestion(
            id="q2",
            type="mcq",
            prompt="Which HTTP status means Unauthorized?",
            options=["200", "401", "404", "500"],
            correctIndex=1,
            explanation="401 indicates missing or invalid authentication.",
            skillTag="API Development",
        ),
    ]
    results, score_pct, correct_count = grade_assessment_submission(
        questions=questions,
        submitted=[
            AssessmentAnswerInput(questionId="q1", selectedIndex=0),
            AssessmentAnswerInput(questionId="q2", selectedIndex=2),
        ],
    )
    assert correct_count == 1
    assert score_pct == 50
    assert results[0].isCorrect is True
    assert results[1].isCorrect is False


def test_verified_score_never_overwrites_self_reported(db_session):
    user = User(
        uid="local:test-1",
        email="learner@example.com",
        full_name="Learner",
        auth_provider="email",
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)

    first = apply_verified_skill_update(db_session, user_id=user.id, skill_name="SQL", new_score=80)
    assert first.verified_score == 80
    assert first.self_reported_level == 40
    assert first.verification_count == 1

    # Manually adjust self-reported level
    first.self_reported_level = 90
    db_session.commit()

    # 65% * 60 + 35% * 80 = 39 + 28 = 67; self-reported stays 90
    second = apply_verified_skill_update(db_session, user_id=user.id, skill_name="SQL", new_score=60)
    assert second.verified_score == 67
    assert second.self_reported_level == 90
    assert second.verification_count == 2


def test_skill_crud_isolated_per_user(client):
    u1 = client.post(
        "/api/auth/signup",
        json={"fullName": "User One", "email": "u1@example.com", "password": "Password123!"},
    ).json()
    u2 = client.post(
        "/api/auth/signup",
        json={"fullName": "User Two", "email": "u2@example.com", "password": "Password123!"},
    ).json()

    created = client.put(
        "/api/skills",
        json={"skillName": "Python", "selfReportedLevel": 75, "source": "self"},
        headers={"Authorization": f"Bearer {u1['token']}"},
    )
    assert created.status_code == 200
    skill_id = created.json()["skill"]["id"]

    # User Two cannot see or delete User One's skill
    u2_list = client.get("/api/skills", headers={"Authorization": f"Bearer {u2['token']}"}).json()
    assert u2_list["skills"] == []

    client.delete(f"/api/skills/{skill_id}", headers={"Authorization": f"Bearer {u2['token']}"})
    u1_list = client.get("/api/skills", headers={"Authorization": f"Bearer {u1['token']}"}).json()
    assert len(u1_list["skills"]) == 1
