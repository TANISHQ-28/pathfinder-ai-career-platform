"""Deterministic predictive career readiness analytics engine."""

from __future__ import annotations

import math
import re
from typing import Any

TARGET_READINESS = 85

ACTION_VERBS = re.compile(
    r"\b(built|build|created|create|deployed|deploy|shipped|developed|trained|implemented|coded|designed|launched|automated|analyzed|scraped|wrote|engineered|completed|project|app|api|dashboard|model|bot|website|portfolio|github|repo|hackathon|internship)\b",
    re.IGNORECASE,
)


def _clamp(val: float, low: float, high: float) -> float:
    return max(low, min(high, val))


def predict_weeks_to_target(
    readiness_score: int, missing_skills_count: int, weekly_hours: int
) -> int:
    hours = max(2, weekly_hours)
    gap_points = max(0, TARGET_READINESS - readiness_score)
    if gap_points == 0:
        return 0
    total_effort_hours = gap_points * 1.9 + missing_skills_count * 7.5
    return max(1, math.ceil(total_effort_hours / hours))


def compute_readiness_metrics(
    profile: dict[str, Any], analysis: dict[str, Any]
) -> dict[str, Any]:
    existing_skills = analysis.get("existingSkills", [])
    missing_skills = analysis.get("missingSkills", [])
    total_skills = len(existing_skills) + len(missing_skills)

    # 1. Skill Overlap (50%)
    skill_overlap_score = (
        round((len(existing_skills) / total_skills) * 100) if total_skills > 0 else 40
    )

    # 2. Hands-on Project Momentum (30%)
    summary = str(profile.get("recent_work_summary", ""))
    resume = profile.get("uploaded_resume") or {}
    resume_skills_count = len(resume.get("skills", []))
    verb_matches = len(ACTION_VERBS.findall(summary))
    momentum_raw = 24 + min(42, verb_matches * 9) + min(18, len(summary) // 22) + min(16, resume_skills_count * 2)
    if profile.get("primary_struggle") == "Tutorial hell":
        momentum_raw -= 10
    project_momentum_score = int(round(_clamp(momentum_raw, 15, 96)))

    # 3. Weekly Study Commitment (20%)
    weekly_hours = int(profile.get("weekly_hours", 10))
    weekly_commitment_score = int(round(_clamp((weekly_hours / 20) * 100, 12, 100)))

    readiness_score = int(
        round(
            skill_overlap_score * 0.5
            + project_momentum_score * 0.3
            + weekly_commitment_score * 0.2
        )
    )

    predicted_weeks = predict_weeks_to_target(
        readiness_score, len(missing_skills), weekly_hours
    )

    # Benchmark comparison rows (up to 6 skills)
    benchmark_rows: list[dict[str, Any]] = []
    for idx, skill in enumerate(existing_skills[:3]):
        current = int(_clamp(72 + (idx % 3) * 6, 62, 88))
        target = 85
        benchmark_rows.append(
            {
                "skill": skill.get("name", "Core Skill"),
                "current": current,
                "benchmark": target,
                "status": "Strength",
            }
        )
    for idx, skill in enumerate(missing_skills[: max(0, 6 - len(benchmark_rows))]):
        priority = skill.get("priority", "medium")
        current = 24 if priority == "high" else 38
        target = 88 if priority == "high" else 78
        benchmark_rows.append(
            {
                "skill": skill.get("name", "Target Skill"),
                "current": current,
                "benchmark": target,
                "status": "Priority Gap" if priority == "high" else "Growth Area",
            }
        )

    return {
        "readiness_score": readiness_score,
        "skill_overlap_score": skill_overlap_score,
        "project_momentum_score": project_momentum_score,
        "weekly_commitment_score": weekly_commitment_score,
        "missing_count": len(missing_skills),
        "existing_count": len(existing_skills),
        "predicted_weeks": predicted_weeks,
        "weekly_hours": weekly_hours,
        "benchmarks": benchmark_rows,
    }
