"""Personalized Project Workspace recommendations and AI resume bullet service."""

from __future__ import annotations

from typing import List

from app.schemas.projects import (
    GeneratedProjectItem,
    GeneratedProjectsPayload,
    ResumeBulletPayload,
)
from app.services.gemini_client import generate_structured_json


def recommend_gap_projects(
    *,
    target_role: str,
    focus_skills: List[str],
    existing_titles: List[str],
    count: int = 2,
    client=None,
) -> List[GeneratedProjectItem]:
    """Generate practical portfolio projects targeting specific skill gaps."""
    safe_count = max(1, min(3, int(count or 2)))
    skills_str = ", ".join(focus_skills) if focus_skills else "core role fundamentals"
    avoid_str = ", ".join(existing_titles[:10]) if existing_titles else "none"

    prompt = (
        f"Recommend exactly {safe_count} original, practical, resume-worthy portfolio projects "
        f"for someone targeting \"{target_role}\".\n"
        f"- Target skill gaps to close: {skills_str}\n"
        f"- Avoid duplicating existing titles: {avoid_str}\n"
        "- No generic todo apps. Include title, description, problemSolved, difficulty "
        "('Beginner'|'Intermediate'|'Advanced'), estimatedTime, skills, deliverables, "
        "checklist (4-5 concrete steps with short ids), and 2-3 optional extensions."
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You design focused, realistic student portfolio projects that close concrete technical skill gaps."
        ),
        response_model=GeneratedProjectsPayload,
        client=client,
    )
    return payload.projects[:safe_count]


def generate_resume_bullet(
    *,
    title: str,
    description: str,
    problem_solved: str,
    skills: List[str],
    deliverables: List[str],
    client=None,
) -> str:
    """Generate one concise, honest, ATS-ready resume bullet for a completed project."""
    prompt = (
        "Write exactly ONE concise, strong, honest resume bullet point (22-35 words) for this completed "
        "portfolio project. Start with a strong action verb. Do NOT invent fake metrics or user counts.\n\n"
        f"Title: {title}\n"
        f"Description: {description}\n"
        f"Problem Solved: {problem_solved}\n"
        f"Skills: {', '.join(skills)}\n"
        f"Deliverables: {', '.join(deliverables)}"
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You write crisp, truthful engineering resume bullets grounded solely in completed work."
        ),
        response_model=ResumeBulletPayload,
        client=client,
    )
    return payload.bullet.strip()
