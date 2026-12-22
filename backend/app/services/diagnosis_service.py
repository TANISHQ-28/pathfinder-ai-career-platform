"""Career diagnosis, skill-gap analysis, roadmap, and starter project generation service.

Phase 1 AI Intelligence Enhancements:
- Grounds recommendations in ALL available profile signals (education, experience, interests,
  achievements, resume skills, verified UserSkill scores, and completed assessment attempts).
- Produces 1 focused primary career direction + at most 2 justified alternatives.
- Clearly separates evidence-based insights from assumptions/uncertainty (never invents experience
  or makes guaranteed job/salary claims).
- Applies deterministic post-processing for path count limits, skill deduplication, realistic
  weekly-hour budgeting, unique IDs, and confidence calibration.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple

from app.schemas.diagnosis import CareerAnalysisPayload, CareerAnalysisResponse
from app.schemas.workspace import DiagnosticProfile
from app.services.gemini_client import generate_structured_json

ConfidenceLevel = Literal["high", "medium", "low"]
_CONFIDENCE_RANK: Dict[str, int] = {"low": 0, "medium": 1, "high": 2}


def get_normalized_target_roles(profile: DiagnosticProfile) -> list[str]:
    if profile.targetRoles:
        cleaned = [r.strip() for r in profile.targetRoles if r and r.strip()]
        if cleaned:
            return cleaned
    if profile.targetRole and profile.targetRole.strip():
        return [profile.targetRole.strip()]
    return []


def assess_input_completeness(
    profile: DiagnosticProfile,
    *,
    user_skills: Optional[Sequence[Dict[str, Any]]] = None,
    recent_assessments: Optional[Sequence[Dict[str, Any]]] = None,
) -> Tuple[ConfidenceLevel, List[str]]:
    """Deterministically assess how much real evidence supports career guidance."""
    limitations: List[str] = []
    score = 0

    summary_len = len((profile.recentWorkSummary or "").strip())
    resume_skills = profile.uploadedResume.extractedSkills if profile.uploadedResume else []
    verified_count = sum(
        1 for s in (user_skills or []) if s.get("verified_score") is not None
    )

    if summary_len >= 100:
        score += 2
    elif summary_len >= 40:
        score += 1
        limitations.append(
            "Background summary is brief; adding specific projects, tools, or coursework will sharpen prioritization."
        )
    else:
        limitations.append(
            "Very limited background details were provided; some skill-level estimates are tentative assumptions."
        )

    if resume_skills:
        score += 1
    else:
        limitations.append("No resume/notes file was uploaded, so undetected skills may be missing.")

    if verified_count > 0 or (recent_assessments and len(recent_assessments) > 0):
        score += 2
    else:
        limitations.append(
            "No skill assessments have been completed yet; current skill levels rely on self-reported input."
        )

    if (profile.education or "").strip() or (profile.academicYearOrExp or "").strip():
        score += 1
    if profile.careerInterests:
        score += 1
    if profile.achievements:
        score += 1

    if score >= 5:
        confidence: ConfidenceLevel = "high"
    elif score >= 3:
        confidence = "medium"
    else:
        confidence = "low"

    # Never classify confidence as "high" solely on self-reported profile information
    has_verified_evidence = verified_count > 0 or bool(recent_assessments)
    if confidence == "high" and not has_verified_evidence:
        confidence = "medium"

    return confidence, limitations


_LIMITATION_STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "been", "by", "for", "from",
    "has", "have", "in", "is", "it", "may", "no", "not", "of", "on", "or",
    "so", "some", "that", "the", "to", "was", "were", "will", "with", "yet",
})


def _limitation_topic(text: str) -> Optional[str]:
    low = text.lower()
    if any(k in low for k in ("resume", "cv")) and any(
        k in low for k in ("no ", "not uploaded", "missing", "without", "none", "absent")
    ):
        return "resume_missing"
    if any(k in low for k in ("assessment", "quiz", "verified", "self-reported")) and any(
        k in low for k in ("no ", "not completed", "none", "rely on", "unverified", "missing", "without", "yet")
    ):
        return "assessments_missing"
    if any(k in low for k in ("background", "summary", "profile")) and any(
        k in low for k in ("brief", "limited", "sparse", "short", "thin", "minimal", "insufficient")
    ):
        return "summary_brief"
    return None


def _limitation_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    return {w for w in words if len(w) > 1 and w not in _LIMITATION_STOPWORDS}


def _deduplicate_limitations(
    deterministic_limitations: Sequence[str],
    model_limitations: Sequence[str],
    *,
    max_items: int = 5,
) -> List[str]:
    """Keep deterministic limitations authoritative while dropping exact/near-duplicate paraphrases."""
    kept: List[str] = []
    kept_exact: set[str] = set()
    kept_topics: set[str] = set()
    kept_token_sets: List[set[str]] = []

    def _try_add(raw: str, *, authoritative: bool) -> None:
        clean = (raw or "").strip()
        if not clean:
            return
        exact_key = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", "", clean.lower())).strip()
        if not exact_key or exact_key in kept_exact:
            return
        topic = _limitation_topic(clean)
        tokens = _limitation_tokens(clean)

        if not authoritative:
            if topic is not None and topic in kept_topics:
                return
            if tokens:
                for prev_tokens in kept_token_sets:
                    if not prev_tokens:
                        continue
                    union = tokens | prev_tokens
                    if union and (len(tokens & prev_tokens) / len(union)) >= 0.6:
                        return

        kept.append(clean)
        kept_exact.add(exact_key)
        if topic is not None:
            kept_topics.add(topic)
        kept_token_sets.append(tokens)

    # 1. System-generated deterministic limitations always come first (authoritative)
    for note in deterministic_limitations:
        _try_add(note, authoritative=True)

    # 2. Keep only distinct, meaningful model-generated limitations
    for note in model_limitations:
        if len(kept) >= max_items:
            break
        _try_add(note, authoritative=False)

    return kept[:max_items]


def _format_profile_context(
    profile: DiagnosticProfile,
    *,
    roles: List[str],
    weekly_hours: int,
    weeks_count: int,
    confidence: ConfidenceLevel,
    limitations: List[str],
    user_skills: Optional[Sequence[Dict[str, Any]]] = None,
    recent_assessments: Optional[Sequence[Dict[str, Any]]] = None,
    interview_summaries: Optional[Sequence[Dict[str, Any]]] = None,
    skill_progressions: Optional[Sequence[Dict[str, Any]]] = None,
) -> str:
    resume_skills = profile.uploadedResume.extractedSkills if profile.uploadedResume else []
    lines = [
        f"- Current Status: {profile.status or 'Not specified'}"
        + (f" ({profile.statusDetail})" if profile.statusDetail else ""),
    ]
    if (profile.education or "").strip():
        lines.append(f"- Education: {profile.education.strip()}")
    if (profile.academicYearOrExp or "").strip():
        lines.append(f"- Academic Year / Experience Level: {profile.academicYearOrExp.strip()}")
    if profile.recentActivities:
        lines.append(f"- Recent Activities: {', '.join(a.strip() for a in profile.recentActivities if a.strip())}")
    lines.append(
        f"- Background & Recent Work Summary: {(profile.recentWorkSummary or '').strip() or 'Not provided'}"
    )
    if resume_skills:
        lines.append(f"- Skills Detected from Uploaded Resume/Notes: {', '.join(resume_skills)}")
    if profile.careerInterests:
        lines.append(f"- Stated Career Interests: {', '.join(i.strip() for i in profile.careerInterests if i.strip())}")
    if profile.achievements:
        lines.append(f"- Achievements / Milestones: {', '.join(a.strip() for a in profile.achievements if a.strip())}")
    if (profile.primaryCareerRole or "").strip():
        lines.append(f"- Previously Selected Primary Career Role: {profile.primaryCareerRole.strip()}")
    lines.append(f"- Target Career Role(s) Selected: {', '.join(roles)}")
    lines.append(f"- Target Horizon: {profile.experienceHorizon or 'Internship / Entry-Level'}")
    lines.append(
        f"- Biggest Struggle: {profile.primaryStruggle or 'Not specified'}"
        + (f" — {profile.struggleDetail}" if profile.struggleDetail else "")
    )
    lines.append(f"- Available Learning Time: {weekly_hours} hours/week over {weeks_count} weeks")

    if user_skills:
        formatted_skills = []
        for s in user_skills[:18]:
            name = str(s.get("skill_name") or "").strip()
            if not name:
                continue
            v_score = s.get("verified_score")
            sr = s.get("self_reported_level")
            if v_score is not None:
                formatted_skills.append(f"{name} (quiz-verified: {v_score}%, self-reported: {sr}%)")
            else:
                formatted_skills.append(f"{name} (self-reported only: {sr}%)")
        if formatted_skills:
            lines.append(f"- Stored Skill Inventory: {'; '.join(formatted_skills)}")

    if recent_assessments:
        formatted_attempts = [
            f"{a.get('topic')} [{a.get('difficulty')}]: {a.get('score_pct')}%"
            for a in recent_assessments[:8]
            if a.get("topic") and a.get("score_pct") is not None
        ]
        if formatted_attempts:
            lines.append(f"- Verified Assessment Evidence (graded quizzes): {'; '.join(formatted_attempts)}")

    if interview_summaries:
        formatted_interviews = [
            f"{iv.get('focus')} [{iv.get('difficulty')}]: {iv.get('overall_score')}%"
            for iv in interview_summaries[:5]
            if iv.get("overall_score") is not None
        ]
        if formatted_interviews:
            lines.append(
                "- Supporting Interview Evidence (non-verifying, NEVER establishes mastery alone): "
                + "; ".join(formatted_interviews)
            )

    if skill_progressions:
        prog_items = [
            f"{p.get('skillName')} -> {p.get('state')} (basis: {p.get('evidenceBasis')}"
            + (f", quiz avg: {p.get('assessmentAvg')}%" if p.get("assessmentAvg") is not None else "")
            + (f", supporting interview avg: {p.get('interviewAvg')}%" if p.get("interviewAvg") is not None else "")
            + ")"
            for p in skill_progressions[:12]
            if p.get("skillName") and p.get("state")
        ]
        if prog_items:
            lines.append(
                "- Read-Only Skill Progression Summary (supporting context): "
                + "; ".join(prog_items)
            )

    lines.append(f"- Deterministic Evidence Confidence: {confidence}")
    if limitations:
        lines.append(f"- Known Input Limitations: {' | '.join(limitations)}")
    return "\n".join(lines)


def _scale_week_tasks_to_budget(tasks: List[Any], weekly_hours: int) -> int:
    """Keep weekly task hours realistic relative to user's declared weeklyHours budget."""
    if not tasks:
        return 0
    total = sum(max(1, int(t.estimatedHours or 1)) for t in tasks)
    budget_cap = max(len(tasks), int(round(weekly_hours * 1.25)))
    if total > budget_cap:
        scale = weekly_hours / total
        for t in tasks:
            t.estimatedHours = max(1, min(40, round(max(1, int(t.estimatedHours or 1)) * scale)))
        # Ensure we didn't still overshoot when tasks are few
        total = sum(t.estimatedHours for t in tasks)
        while total > budget_cap and any(t.estimatedHours > 1 for t in tasks):
            largest = max(tasks, key=lambda x: x.estimatedHours)
            largest.estimatedHours -= 1
            total -= 1
    else:
        for t in tasks:
            t.estimatedHours = max(1, min(40, int(t.estimatedHours or 1)))
    return sum(t.estimatedHours for t in tasks)


def validate_and_normalize_analysis(
    payload: CareerAnalysisPayload,
    *,
    weeks_count: int,
    weekly_hours: int,
    confidence: ConfidenceLevel,
    deterministic_limitations: List[str],
) -> CareerAnalysisPayload:
    """Enforce focus, consistency, unique IDs, realistic hours, and calibrated confidence."""
    # 1. Recommended paths: strictly 1 primary + at most 2 justified alternatives
    if payload.recommendedPaths:
        paths = payload.recommendedPaths[:3]
        for idx, path in enumerate(paths):
            path.roleRank = "primary" if idx == 0 else "alternative"
        payload.recommendedPaths = paths
        payload.primaryDirection = paths[0].title.strip() or payload.primaryDirection
    elif not payload.primaryDirection:
        payload.primaryDirection = None

    # 2. Deduplicate skills (existing vs missing, case-insensitive)
    seen_existing: set[str] = set()
    clean_existing = []
    for skill in payload.skills.existing:
        key = skill.name.strip().lower()
        if not key or key in seen_existing:
            continue
        seen_existing.add(key)
        if not skill.gapStatus:
            lvl = (skill.currentLevel or "").lower()
            skill.gapStatus = (
                "strong"
                if any(tok in lvl for tok in ("advanced", "strong", "solid", "proficient"))
                else "needs_improvement"
            )
        clean_existing.append(skill)
    payload.skills.existing = clean_existing

    seen_missing: set[str] = set()
    clean_missing = []
    for skill in payload.skills.missing:
        key = skill.name.strip().lower()
        if not key or key in seen_missing or key in seen_existing:
            continue
        seen_missing.add(key)
        if not skill.demonstratedStatus:
            skill.demonstratedStatus = "missing"
        clean_missing.append(skill)
    # Sort missing skills by priority so most impactful gaps always appear first
    prio_rank = {"Core": 0, "High": 1, "Supporting": 2}
    clean_missing.sort(key=lambda s: prio_rank.get(s.priority, 9))
    payload.skills.missing = clean_missing[:6]

    # 3. Roadmap: ordered weeks, unique IDs, realistic weekly hours matching task sums
    sorted_weeks = sorted(payload.roadmap, key=lambda w: w.weekNumber)[:weeks_count]
    used_task_ids: set[str] = set()
    for w_idx, week in enumerate(sorted_weeks, start=1):
        week.weekNumber = w_idx
        for t_idx, task in enumerate(week.tasks, start=1):
            candidate = (task.id or "").strip()
            if not candidate or candidate in used_task_ids:
                candidate = f"w{w_idx}-t{t_idx}"
            while candidate in used_task_ids:
                candidate = f"{candidate}x"
            task.id = candidate
            used_task_ids.add(candidate)
        week.estimatedHours = _scale_week_tasks_to_budget(week.tasks, weekly_hours)
    payload.roadmap = sorted_weeks

    # 4. Projects: unique milestone IDs
    used_ms_ids: set[str] = set()
    for p_idx, proj in enumerate(payload.projects[:2], start=1):
        if not (proj.id or "").strip():
            proj.id = f"proj-{p_idx}"
        for m_idx, ms in enumerate(proj.milestones, start=1):
            candidate = (ms.id or "").strip()
            if not candidate or candidate in used_ms_ids:
                candidate = f"p{p_idx}-m{m_idx}"
            while candidate in used_ms_ids:
                candidate = f"{candidate}x"
            ms.id = candidate
            used_ms_ids.add(candidate)
    payload.projects = payload.projects[:2]

    # 5. Calibrate confidence (never overclaim above deterministic evidence floor)
    model_conf = payload.guidanceConfidence
    if model_conf is None or _CONFIDENCE_RANK.get(model_conf, 0) > _CONFIDENCE_RANK[confidence]:
        payload.guidanceConfidence = confidence

    payload.inputLimitations = _deduplicate_limitations(
        deterministic_limitations,
        payload.inputLimitations or [],
        max_items=5,
    )

    # 6. Ensure concrete immediate next action exists
    if not (payload.nextImmediateAction or "").strip():
        if payload.roadmap and payload.roadmap[0].tasks:
            first_task = payload.roadmap[0].tasks[0]
            payload.nextImmediateAction = (
                f"Start Week 1 with \"{first_task.title}\" (~{first_task.estimatedHours} hrs)."
            )

    return payload


def generate_career_diagnosis(
    profile: DiagnosticProfile,
    client=None,
    *,
    user_skills: Optional[Sequence[Dict[str, Any]]] = None,
    recent_assessments: Optional[Sequence[Dict[str, Any]]] = None,
    interview_summaries: Optional[Sequence[Dict[str, Any]]] = None,
    skill_progressions: Optional[Sequence[Dict[str, Any]]] = None,
) -> CareerAnalysisResponse:
    """Generate focused, evidence-grounded career guidance, skill gaps, roadmap, and 2 projects."""
    roles = get_normalized_target_roles(profile)
    if not roles:
        raise ValueError("Please select at least one target career role.")

    weeks_count = min(max(int(profile.timelineWeeks or 6), 4), 8)
    weekly_hours = min(max(int(profile.weeklyHours or 10), 3), 45)
    confidence, deterministic_limitations = assess_input_completeness(
        profile,
        user_skills=user_skills,
        recent_assessments=recent_assessments,
    )

    context_block = _format_profile_context(
        profile,
        roles=roles,
        weekly_hours=weekly_hours,
        weeks_count=weeks_count,
        confidence=confidence,
        limitations=deterministic_limitations,
        user_skills=user_skills,
        recent_assessments=recent_assessments,
        interview_summaries=interview_summaries,
        skill_progressions=skill_progressions,
    )

    prompt = (
        f"Produce a focused, evidence-grounded career diagnosis, prioritized skill-gap plan, "
        f"{weeks_count}-week phase-structured roadmap, and 2 practical portfolio project blueprints "
        "tailored specifically to this learner.\n\n"
        f"LEARNER PROFILE (ONLY USE FACTS PRESENT BELOW — DO NOT INVENT EXPERIENCE):\n"
        f"{context_block}\n\n"
        "STRICT INTELLIGENCE & QUALITY REQUIREMENTS:\n"
        "1. FOCUSED CAREER RECOMMENDATIONS (`recommendedPaths` & `primaryDirection`):\n"
        "   - Recommend EXACTLY 1 primary career direction first (`roleRank: 'primary'`).\n"
        "   - Add 0 to 2 alternative directions ONLY if justified by the learner's stated goals/skills (`roleRank: 'alternative'`). NEVER return more than 3 total.\n"
        "   - For every path, populate `evidenceBasis` (specific facts from the learner profile), `assumptionsOrUncertainty` (what is uncertain or assumed), and for alternatives `whyNotNowOrTradeoff`.\n"
        "   - Set `primaryDirection` to the exact title of the primary recommended path.\n"
        "2. MEANINGFUL SKILL-GAP ANALYSIS (`skills.existing` & `skills.missing`):\n"
        "   - `existing`: 3-6 skills genuinely evidenced above. Set `gapStatus` to `'strong'` or `'needs_improvement'`, and `verificationNote` (distinguish quiz-verified scores vs self-reported/resume-only).\n"
        "   - `missing`: 5-6 distinct skills NOT duplicated in `existing`, prioritized honestly (do NOT mark everything `Core` — aim for 2-3 `Core`, 2 `High`, 1-2 `Supporting`).\n"
        "   - For each missing skill, explain `whyItMatters` for the primary direction, `demonstratedStatus` (`'missing'`, `'needs_improvement'`, or `'not_demonstrated'`), `howToPractice`, `successCriteria` (observable proof of mastery), and `nextStepAfter`.\n"
        f"3. PERSONALIZED, REALISTIC {weeks_count}-WEEK ROADMAP (`roadmap`):\n"
        f"   - EXACTLY {weeks_count} weeks ordered by logical prerequisites (Week 1 starts from what they already know, never skips needed basics or repeats mastered topics).\n"
        "   - Group weeks into clear phases using `phase` (e.g. 'Phase 1 · Foundations', 'Phase 2 · Core Execution', 'Phase 3 · Applied Project & Readiness').\n"
        "   - Every week must include `learningObjective`, `prerequisites`, measurable `milestoneOutcome`, and 3 focused tasks.\n"
        f"   - Keep EACH week's tasks summing to roughly {weekly_hours} hours (do NOT overload the schedule!).\n"
        "   - Every task must have a unique id (w1-t1, w1-t2, ...), category strictly in ['Build', 'Learn', 'Ship', 'Practice'], plus concise `whyItMatters`, `practiceMethod`, `successCriteria`, and `nextStep`.\n"
        "   - Ensure every `Core` missing skill is directly practiced inside the roadmap and/or projects.\n"
        "4. PROJECTS (`projects`):\n"
        "   - Exactly 2 portfolio projects that close the highest-priority gaps for the primary direction, each with 4 unique milestone ids (p1-m1, etc.).\n"
        "5. RELIABILITY, UNCERTAINTY & TONE:\n"
        "   - NEVER promise guaranteed jobs, placement odds, or specific salary figures.\n"
        "   - NEVER invent degrees, internships, tools, or projects the learner did not mention.\n"
        "   - Explicitly distinguish verified assessment evidence from supporting interview signals and self-reported inputs; never treat interview-only evidence as verified mastery.\n"
        "   - Avoid generic advice that could apply to any student — reference their actual inputs.\n"
        f"   - Set `guidanceConfidence` no higher than '{confidence}', list any gaps in `inputLimitations`, and write a single concrete `nextImmediateAction`.\n"
        "   - Write in clear, practical, encouraging mentor English."
    )

    payload = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You are an honest, practical, evidence-grounded tech career mentor. "
            "Prioritize focus over broad lists, distinguish verified facts from assumptions, "
            "enforce prerequisite order and realistic time budgets, and never make unsupported "
            "job or salary guarantees."
        ),
        response_model=CareerAnalysisPayload,
        client=client,
    )

    normalized = validate_and_normalize_analysis(
        payload,
        weeks_count=weeks_count,
        weekly_hours=weekly_hours,
        confidence=confidence,
        deterministic_limitations=deterministic_limitations,
    )

    return CareerAnalysisResponse(
        **normalized.model_dump(),
        generatedAt=datetime.now(timezone.utc).isoformat(),
    )
