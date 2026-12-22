"""Personalized roadmap and portfolio project customization service."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.schemas.roadmap import RoadmapUpdatePayload
from app.schemas.workspace import DiagnosticProfile
from app.services.gemini_client import generate_structured_json


def build_student_context(
    profile: Optional[DiagnosticProfile],
    analysis: Optional[Dict[str, Any]],
    completed_task_ids: Optional[List[str]] = None,
) -> str:
    """Render full student context block for both roadmap updates and mentor chat."""
    if not profile:
        return (
            "The student has not completed onboarding yet. Give friendly, practical tech career "
            "advice tailored to students."
        )

    roles = profile.targetRoles or ([profile.targetRole] if profile.targetRole else [])
    completed_set = set(completed_task_ids or [])

    if profile.uploadedResume:
        resume_line = (
            f'- Uploaded Resume/Notes: "{profile.uploadedResume.fileName}" — '
            f"Detected Skills: {', '.join(profile.uploadedResume.extractedSkills) or 'None listed'}"
        )
    else:
        resume_line = "- Uploaded Resume/Notes: None"

    analysis_block = "- Current Roadmap & Diagnosis: Not generated yet."
    if analysis:
        roadmap = analysis.get("roadmap") or []
        projects = analysis.get("projects") or []
        skills = analysis.get("skills") or {}
        existing = skills.get("existing") or []
        missing = skills.get("missing") or []
        audit = analysis.get("momentumAudit") or {}
        approach = analysis.get("studyApproach") or {}

        total_tasks = sum(len(w.get("tasks") or []) for w in roadmap)
        done_tasks = sum(
            1
            for w in roadmap
            for t in (w.get("tasks") or [])
            if t.get("id") in completed_set
        )

        roadmap_lines = []
        for week in roadmap:
            task_lines = [
                f"    * [{'DONE' if t.get('id') in completed_set else 'TODO'}] "
                f"({t.get('id')}) {t.get('title')} ({t.get('category')}, {t.get('estimatedHours')}h)"
                for t in (week.get("tasks") or [])
            ]
            roadmap_lines.append(
                f"  Week {week.get('weekNumber')}: {week.get('title')} "
                f"({week.get('focusArea')}, {week.get('estimatedHours')}h)\n"
                + "\n".join(task_lines)
            )

        project_lines = [
            f"  Project {idx + 1} ({p.get('id')}): {p.get('title')} — {p.get('tagline')} | "
            f"Stack: {', '.join(p.get('techStack') or [])} | "
            f"Gaps: {', '.join(p.get('skillGapsClosed') or [])}"
            for idx, p in enumerate(projects)
        ]

        existing_str = ", ".join(
            f"{s.get('name')} ({s.get('currentLevel')})" for s in existing
        )
        missing_str = ", ".join(
            f"{s.get('name')} [{s.get('priority')}]" for s in missing
        )
        analysis_block = (
            f"- Momentum Verdict: {audit.get('honestVerdict', '')}\n"
            f"- Custom Study Approach: {approach.get('strategyName', '')} ({approach.get('weeklySplit', '')})\n"
            f"- Existing Skills: {existing_str}\n"
            f"- Missing Skills: {missing_str}\n"
            f"- Roadmap Progress: {done_tasks}/{total_tasks} weekly tasks completed\n"
            "- CURRENT ROADMAP:\n"
            + "\n".join(roadmap_lines)
            + "\n- CURRENT PORTFOLIO PROJECTS:\n"
            + "\n".join(project_lines)
        )

    return (
        "FULL STUDENT CONTEXT:\n"
        f"- Status: {profile.status or 'Student'}"
        f"{f' ({profile.statusDetail})' if profile.statusDetail else ''}\n"
        f"{resume_line}\n"
        f"- Free-Text Background & Recent Work: {profile.recentWorkSummary or 'Not specified'}\n"
        f"- Target Career Role(s): {', '.join(roles) or 'Exploring tech roles'} "
        f"({profile.experienceHorizon or 'Internship / Entry-Level'})\n"
        f"- Biggest Struggle: {profile.primaryStruggle or 'Not specified'}\n"
        f"- Weekly Time Commitment: {profile.weeklyHours} hrs/week over {profile.timelineWeeks or 6} weeks\n"
        f"{analysis_block}"
    )


def regenerate_roadmap_and_projects(
    *,
    profile: Optional[DiagnosticProfile],
    analysis: Dict[str, Any],
    completed_task_ids: Optional[List[str]],
    adjustment_instructions: str,
    client=None,
) -> RoadmapUpdatePayload:
    """Apply explicit user customization instructions to the roadmap and 2 portfolio projects."""
    full_context = build_student_context(profile, analysis, completed_task_ids)
    weekly_hours = min(max(int(profile.weeklyHours if profile else 12), 3), 45)
    default_weeks = len(analysis.get("roadmap") or []) or (profile.timelineWeeks if profile else 6)

    prompt = (
        "Update this student's existing Roadmap & 2 Portfolio Projects based on their requested change.\n\n"
        f"{full_context}\n\n"
        f'REQUESTED MODIFICATION:\n"{adjustment_instructions}"\n\n'
        "STRICT UPDATE RULES:\n"
        "1. Directly apply the requested modification across weekly checklist items, difficulty, pacing, and the 2 projects.\n"
        "2. Keep language warm, practical, student-friendly, and free of corporate jargon.\n"
        f"3. Unless explicitly asked to change weeks, keep {default_weeks} weeks ordered by prerequisites with 3 actionable tasks/week totaling roughly {weekly_hours} hrs/week.\n"
        "4. Preserve exact task IDs for unchanged [DONE] tasks so completed progress is kept.\n"
        "5. Keep category strictly one of: 'Build', 'Learn', 'Ship', 'Practice'. Include concise `whyItMatters`, `practiceMethod`, `successCriteria`, and `nextStep` on updated tasks.\n"
        "6. Return exactly 2 updated portfolio projects, each with 4 concrete milestones.\n"
        "7. Never invent user experience or make guaranteed job, placement, or salary claims."
    )

    return generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You update student learning roadmaps and portfolio project blueprints cleanly and "
            "accurately in response to explicit customization requests."
        ),
        response_model=RoadmapUpdatePayload,
        client=client,
    )
