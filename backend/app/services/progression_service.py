"""Deterministic skill progression classification service (Phase 2.2A).

Design guarantees:
- Purely deterministic, read-only, ZERO Gemini API calls.
- Reuses `list_user_evidence_events()` and Phase 2.1 difficulty constants.
- Never modifies `UserSkill.verified_score`, `UserSkill.self_reported_level`,
  roadmaps, or milestone records.
- Strictly owner-scoped by `user_id` on every database query.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Optional, Sequence, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import SkillEvidenceEvent, UserSkill
from app.schemas.adaptive import (
    EvidenceBasis,
    ProgressionCounts,
    ProgressionState,
    SkillProgressionOverview,
    SkillProgressionSummary,
)
from app.services.evidence_service import (
    ASSESSMENT_DIFFICULTY_RANK,
    list_user_evidence_events,
    normalize_difficulty,
)
from app.utils.json_helpers import clamp_pct, normalize_skill_key

PROGRESSION_WINDOW_SIZE: int = 5
RECENT_CHECK_WINDOW: int = 3
NOISE_THRESHOLD_PTS: int = 10

PERSISTENT_WEAK_ASSESSMENT_MAX: int = 59  # < 60
PERSISTENT_WEAK_INTERVIEW_MAX: int = 54  # < 55
MASTERED_MIN_AVG: int = 85
MASTERED_MIN_LATEST: int = 80
MASTERED_INTERVIEW_FLOOR: int = 65
STEP_UP_IMPROVING_MIN: int = 75
STEP_UP_PREV_MIN: int = 60
SINGLE_ASSESSMENT_MIN_STEADY: int = 60


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _find_same_difficulty_pair(
    assessments_chrono: Sequence[SkillEvidenceEvent],
) -> Optional[Tuple[SkillEvidenceEvent, SkillEvidenceEvent]]:
    """Return the latest `(prev, latest)` assessment pair sharing the same difficulty tier."""
    if len(assessments_chrono) < 2:
        return None
    latest = assessments_chrono[-1]
    latest_diff = normalize_difficulty(latest.difficulty)
    for candidate in reversed(assessments_chrono[:-1]):
        if normalize_difficulty(candidate.difficulty) == latest_diff:
            return candidate, latest
    return None


def _find_step_up_pair(
    assessments_chrono: Sequence[SkillEvidenceEvent],
) -> Optional[Tuple[SkillEvidenceEvent, SkillEvidenceEvent]]:
    """Return `(prev, latest)` when the latest assessment is strictly higher difficulty."""
    if len(assessments_chrono) < 2:
        return None
    latest = assessments_chrono[-1]
    prev = assessments_chrono[-2]
    if (
        ASSESSMENT_DIFFICULTY_RANK[normalize_difficulty(latest.difficulty)]
        > ASSESSMENT_DIFFICULTY_RANK[normalize_difficulty(prev.difficulty)]
    ):
        return prev, latest
    return None


def _determine_evidence_basis(assessment_count: int, interview_count: int) -> EvidenceBasis:
    if assessment_count > 0 and interview_count > 0:
        return "assessment_and_interview"
    if assessment_count > 0:
        return "assessment"
    if interview_count > 0:
        return "interview_only"
    return "self_only"


def classify_skill_progression(
    *,
    skill_key: str,
    skill_name: str,
    events_recent_first: Sequence[SkillEvidenceEvent],
    verified_score: Optional[int] = None,
    self_reported_level: Optional[int] = None,
    now: Optional[datetime] = None,
) -> SkillProgressionSummary:
    """Deterministically classify one skill's progression from up to its latest 5 events.

    Precedence (validated to prevent contradictory outcomes):
    1. `needs_verification` (insufficient or unverified evidence)
    2. `persistent_weakness` (requires >= 2 weak signals in latest 3 events)
    3. `declining` (same-difficulty assessment drop >= 10 pts; ignores step-ups & caps)
    4. `mastered` (Intermediate/Advanced assessments only; blocked by recent weak evidence)
    5. `improving` (same-difficulty gain >= 10 pts or strong difficulty step-up)
    6. `steady` (sufficient evidence with stable performance within noise band)
    """
    ref_now = _ensure_utc(now) or datetime.now(timezone.utc)
    window = list(events_recent_first[:PROGRESSION_WINDOW_SIZE])
    chrono = list(reversed(window))

    assessments = [e for e in chrono if e.source_type == "assessment"]
    interviews = [e for e in chrono if e.source_type == "interview"]
    a_count = len(assessments)
    i_count = len(interviews)
    basis = _determine_evidence_basis(a_count, i_count)

    # Aggregate weighted metrics (assessment + interview) separately from assessment-only
    weighted_score: Optional[int] = None
    if chrono:
        total_weight = sum(float(e.evidence_weight) for e in chrono if e.evidence_weight > 0)
        if total_weight > 0:
            weighted_score = clamp_pct(
                sum(e.normalized_score * float(e.evidence_weight) for e in chrono) / total_weight
            )

    assessment_avg: Optional[int] = (
        clamp_pct(sum(e.normalized_score for e in assessments) / a_count) if a_count else None
    )
    interview_avg: Optional[int] = (
        clamp_pct(sum(e.normalized_score for e in interviews) / i_count) if i_count else None
    )

    max_diff: Optional[str] = None
    if assessments:
        max_diff = max(
            (normalize_difficulty(e.difficulty) for e in assessments),
            key=lambda d: ASSESSMENT_DIFFICULTY_RANK[d],
        )
    elif interviews:
        max_diff = max(
            (normalize_difficulty(e.difficulty) for e in interviews),
            key=lambda d: ASSESSMENT_DIFFICULTY_RANK[d],
        )

    last_event_dt = _ensure_utc(chrono[-1].created_at) if chrono else None
    days_since: Optional[int] = None
    if last_event_dt is not None:
        days_since = max(0, (ref_now - last_event_dt).days)

    same_pair = _find_same_difficulty_pair(assessments)
    step_up_pair = _find_step_up_pair(assessments)
    delta_points: Optional[int] = None
    if same_pair is not None:
        delta_points = same_pair[1].normalized_score - same_pair[0].normalized_score
    elif step_up_pair is not None:
        delta_points = step_up_pair[1].normalized_score - step_up_pair[0].normalized_score

    # Helper to build output cleanly
    def _build(
        state: ProgressionState,
        note: str,
        *,
        low_single_signal: bool = False,
    ) -> SkillProgressionSummary:
        return SkillProgressionSummary(
            skillKey=skill_key,
            skillName=skill_name,
            state=state,
            evidenceBasis=basis,
            verifiedScore=verified_score,
            selfReportedLevel=self_reported_level,
            weightedScore=weighted_score,
            assessmentAvg=assessment_avg,
            interviewAvg=interview_avg,
            assessmentCount=a_count,
            interviewCount=i_count,
            windowEventCount=len(chrono),
            maxDifficulty=max_diff,  # type: ignore[arg-type]
            deltaPoints=delta_points,
            daysSinceLastEvidence=days_since,
            lastEventAt=last_event_dt.isoformat() if last_event_dt else None,
            confidenceNote=note,
            lowSingleSignal=low_single_signal,
        )

    # ── 1. No graded evidence at all (self-reported / resume only) ──
    if not chrono:
        return _build(
            "needs_verification",
            "No graded assessment or interview evidence recorded yet; relies on self-reported input.",
        )

    # Recent-3 slice used for persistent weakness & mastery safety gates
    last_3 = chrono[-RECENT_CHECK_WINDOW:]
    weak_assessments_recent = [
        e
        for e in last_3
        if e.source_type == "assessment" and e.normalized_score <= PERSISTENT_WEAK_ASSESSMENT_MAX
    ]
    weak_interviews_recent = [
        e
        for e in last_3
        if e.source_type == "interview" and e.normalized_score <= PERSISTENT_WEAK_INTERVIEW_MAX
    ]

    # ── 1b. Interview-only evidence (never mastered/steady/improving/declining alone) ──
    if a_count == 0:
        if len(weak_interviews_recent) >= 2:
            return _build(
                "persistent_weakness",
                "Repeated low supporting interview scores detected; take a skill assessment to verify.",
            )
        if i_count == 1:
            return _build(
                "needs_verification",
                "Only 1 supporting interview signal recorded; complete a skill assessment to verify.",
                low_single_signal=(interviews[-1].normalized_score <= PERSISTENT_WEAK_INTERVIEW_MAX),
            )
        return _build(
            "needs_verification",
            "Supporting interview signals exist, but an assessment is required to verify mastery or stability.",
        )

    # ── 1c. Single weak assessment without confirming weak signal ──
    if a_count == 1 and i_count == 0 and assessments[-1].normalized_score < SINGLE_ASSESSMENT_MIN_STEADY:
        return _build(
            "needs_verification",
            "Single low assessment recorded; complete another assessment before treating this as a persistent weakness.",
            low_single_signal=True,
        )

    # ── 2. Persistent weakness (requires >= 2 weak signals in latest 3 events) ──
    if len(weak_assessments_recent) >= 2 or (
        len(weak_assessments_recent) >= 1 and len(weak_interviews_recent) >= 1
    ):
        return _build(
            "persistent_weakness",
            "Multiple recent weak results indicate a persistent gap that needs targeted practice.",
        )

    # ── 3. Declining (strictly same-difficulty assessment drop >= 10 pts) ──
    # Lower-difficulty Beginner caps and strict difficulty step-ups never cause false declines.
    if same_pair is not None:
        same_delta = same_pair[1].normalized_score - same_pair[0].normalized_score
        if same_delta <= -NOISE_THRESHOLD_PTS:
            return _build(
                "declining",
                f"Latest {normalize_difficulty(same_pair[1].difficulty)} assessment dropped by {abs(same_delta)} pts compared with prior attempt.",
            )

    # ── 4. Mastered (Intermediate/Advanced assessments only; blocked by recent weak evidence) ──
    latest_assessment = assessments[-1]
    latest_a_diff = normalize_difficulty(latest_assessment.difficulty)
    recent_interviews_3 = [e for e in last_3 if e.source_type == "interview"]
    has_weak_recent_interview = any(
        e.normalized_score < MASTERED_INTERVIEW_FLOOR for e in recent_interviews_3
    )
    has_mastery_tier = (
        max_diff in ("Intermediate", "Advanced")
        and latest_assessment.normalized_score >= MASTERED_MIN_LATEST
        and assessment_avg is not None
        and assessment_avg >= MASTERED_MIN_AVG
        and not has_weak_recent_interview
    )
    meets_mastery_count = (a_count >= 2) or (
        latest_a_diff == "Advanced" and latest_assessment.normalized_score >= MASTERED_MIN_AVG
    )
    if has_mastery_tier and meets_mastery_count:
        note = (
            "Demonstrated strong proficiency across Intermediate/Advanced assessments."
            if a_count >= 2
            else "Strong Advanced assessment score recorded; a follow-up check will strengthen confidence."
        )
        return _build("mastered", note)

    # ── 5. Improving (same-difficulty gain >= 10 pts OR strong difficulty step-up) ──
    if same_pair is not None:
        same_delta = same_pair[1].normalized_score - same_pair[0].normalized_score
        if same_delta >= NOISE_THRESHOLD_PTS and same_pair[1].normalized_score >= 55:
            return _build(
                "improving",
                f"Latest {normalize_difficulty(same_pair[1].difficulty)} assessment improved by +{same_delta} pts.",
            )
    if step_up_pair is not None:
        prev_a, latest_a = step_up_pair
        if (
            latest_a.normalized_score >= STEP_UP_IMPROVING_MIN
            and prev_a.normalized_score >= STEP_UP_PREV_MIN
        ):
            return _build(
                "improving",
                f"Stepped up from {normalize_difficulty(prev_a.difficulty)} to {normalize_difficulty(latest_a.difficulty)} while maintaining strong performance ({latest_a.normalized_score}%).",
            )

    # ── 6. Steady (sufficient evidence, performance within noise band or solid baseline) ──
    if step_up_pair is not None and (
        step_up_pair[1].normalized_score - step_up_pair[0].normalized_score < -NOISE_THRESHOLD_PTS
    ):
        return _build(
            "steady",
            f"Stepped up from {normalize_difficulty(step_up_pair[0].difficulty)} to {normalize_difficulty(step_up_pair[1].difficulty)}; score adjustment is treated as expected difficulty ramp rather than decline.",
        )

    if has_weak_recent_interview:
        return _build(
            "steady",
            "Assessment scores remain stable, but a recent supporting interview score was below 65% — consider targeted practice.",
        )

    if a_count == 1 and latest_a_diff == "Beginner":
        return _build(
            "steady",
            "Beginner assessment passed (capped at 70 normalized proficiency); try an Intermediate assessment to progress toward mastery.",
        )

    return _build(
        "steady",
        "Performance is stable within normal variation across recent evidence.",
    )


def get_user_skill_progressions(
    db: Session,
    *,
    user_id: int,
    now: Optional[datetime] = None,
) -> SkillProgressionOverview:
    """Compute owner-scoped deterministic progression summaries for all known user skills."""
    user_skills = list(
        db.scalars(select(UserSkill).where(UserSkill.user_id == user_id)).all()
    )
    skill_by_key: Dict[str, UserSkill] = {s.skill_key: s for s in user_skills if s.skill_key}

    # Gather all distinct skill_keys that have evidence events for this user only
    ev_keys_rows = list(
        db.execute(
            select(SkillEvidenceEvent.skill_key, SkillEvidenceEvent.skill_name)
            .where(SkillEvidenceEvent.user_id == user_id)
            .distinct()
        ).all()
    )
    display_names: Dict[str, str] = {k: s.skill_name for k, s in skill_by_key.items()}
    all_keys: set[str] = set(skill_by_key.keys())
    for raw_key, raw_name in ev_keys_rows:
        norm_key = normalize_skill_key(raw_key)
        if not norm_key:
            continue
        all_keys.add(norm_key)
        display_names.setdefault(norm_key, raw_name)

    summaries: List[SkillProgressionSummary] = []
    counts = ProgressionCounts()

    for key in sorted(all_keys):
        recent_events = list_user_evidence_events(
            db,
            user_id=user_id,
            skill_key=key,
            limit=PROGRESSION_WINDOW_SIZE,
        )
        u_skill = skill_by_key.get(key)
        summary = classify_skill_progression(
            skill_key=key,
            skill_name=display_names.get(key, key),
            events_recent_first=recent_events,
            verified_score=u_skill.verified_score if u_skill else None,
            self_reported_level=u_skill.self_reported_level if u_skill else None,
            now=now,
        )
        summaries.append(summary)

        if summary.state == "mastered":
            counts.mastered += 1
        elif summary.state == "improving":
            counts.improving += 1
        elif summary.state == "steady":
            counts.steady += 1
        elif summary.state == "declining":
            counts.declining += 1
        elif summary.state == "persistent_weakness":
            counts.persistentWeakness += 1
        else:
            counts.needsVerification += 1

    return SkillProgressionOverview(skills=summaries, summary=counts)
