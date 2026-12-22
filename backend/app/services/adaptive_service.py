"""Deterministic adaptive roadmap recommendation engine and transactional applier (Phase 2.2B).

Design guarantees:
- Evaluation, proposal creation, deduplication, cooldown, listing, dismissal, and default
  application execute purely deterministically (ZERO Gemini API calls).
- Optional AI polish (`use_ai_polish=True`) is disabled by default, makes at most ONE Gemini
  call solely to refine newly authored/modified mutable task wording, enforces strict
  post-validation & completion locks, and falls back cleanly on any failure.
- Completed milestones (keys, content, week assignments, status, exact `completed_at`
  timestamps) are deterministically locked and never modified or reset.
- Every query explicitly scopes by `user_id` because FastAPI's direct PostgreSQL connection
  may bypass Supabase RLS.
"""

from __future__ import annotations

import copy
import hashlib
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from pydantic import BaseModel, Field
from sqlalchemy import desc, select, update
from sqlalchemy.orm import Session

from app.models.entities import (
    CareerAnalysis,
    CareerProfile,
    CareerRoadmap,
    RoadmapAdaptation,
    RoadmapMilestone,
    SkillEvidenceEvent,
    User,
)
from app.schemas.adaptive import SkillProgressionSummary
from app.services.evidence_service import list_user_evidence_events
from app.services.gemini_client import generate_structured_json
from app.services.progression_service import get_user_skill_progressions
from app.services.progress_service import log_activity, record_progress_snapshot
from app.services.roadmap_history_service import (
    create_roadmap_snapshot,
    get_active_roadmap,
    load_milestone_completion_locks,
    sync_career_analyses_cache,
)
from app.utils.json_helpers import json_dumps, normalize_skill_key

STALE_REVISION_DAYS: int = 30
DEFAULT_WEEKLY_HOURS: int = 12
REPACE_COMPLETION_CEILING: float = 0.35
RECENT_ACTIVITY_DAYS: int = 14
STALE_ROADMAP_MIN_DAYS: int = 7
_FOUNDATIONAL_RE = re.compile(
    r"\b(basics?|fundamentals?|intro(?:duction)?|getting started|overview|primer|beginner|101)\b",
    re.IGNORECASE,
)


class AdaptationNotFoundError(LookupError):
    """Raised when an adaptation or roadmap does not exist for the authenticated user."""


class AdaptationConflictError(RuntimeError):
    """Raised when an adaptation cannot be applied/dismissed due to state conflict."""


class _PolishedTaskItem(BaseModel):
    taskId: str
    title: str = Field(..., min_length=2, max_length=120)
    detail: str = Field(..., min_length=4, max_length=400)


class _TaskPolishPayload(BaseModel):
    tasks: List[_PolishedTaskItem] = Field(default_factory=list)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _text_mentions_skill(text: str, skill_name: str, skill_key: str) -> bool:
    hay = (text or "").lower()
    if not hay:
        return False
    candidates = {skill_name.strip().lower(), skill_key.replace("-", " ").strip().lower()}
    for cand in candidates:
        if not cand or len(cand) < 2:
            continue
        pattern = r"(?<![a-z0-9])" + re.escape(cand) + r"(?![a-z0-9])"
        if re.search(pattern, hay):
            return True
    return False


def _week_mentions_skill(week: Dict[str, Any], skill_name: str, skill_key: str) -> bool:
    chunks = [
        str(week.get("title") or ""),
        str(week.get("focusArea") or ""),
        str(week.get("milestoneOutcome") or ""),
        " ".join(str(t) for t in (week.get("topics") or [])),
        " ".join(str(s) for s in (week.get("requiredSkills") or [])),
    ]
    return _text_mentions_skill(" ".join(chunks), skill_name, skill_key)


def _task_mentions_skill(task: Dict[str, Any], skill_name: str, skill_key: str) -> bool:
    combined = f"{task.get('title') or ''} {task.get('detail') or ''}"
    return _text_mentions_skill(combined, skill_name, skill_key)


def _is_foundational_task(task: Dict[str, Any]) -> bool:
    cat = str(task.get("category") or "")
    text = f"{task.get('title') or ''} {task.get('detail') or ''}"
    return cat == "Learn" or bool(_FOUNDATIONAL_RE.search(text))


def _compute_trigger_signature(
    *,
    base_roadmap_id: int,
    trigger_types: Sequence[str],
    affected_skill_keys: Sequence[str],
    trigger_event_ids: Sequence[int],
) -> str:
    raw = "|".join(
        [
            str(base_roadmap_id),
            ",".join(sorted(set(trigger_types))),
            ",".join(sorted(set(affected_skill_keys))),
            ",".join(str(i) for i in sorted(set(trigger_event_ids))),
        ]
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _unique_task_id(base: str, used: Set[str]) -> str:
    slug = normalize_skill_key(base) or "task"
    candidate = slug
    counter = 2
    while candidate in used:
        candidate = f"{slug}-{counter}"
        counter += 1
    used.add(candidate)
    return candidate


def _get_weekly_hours(db: Session, user_id: int) -> int:
    profile = db.scalar(select(CareerProfile).where(CareerProfile.user_id == user_id))
    hours = int(profile.weekly_hours) if profile and profile.weekly_hours else DEFAULT_WEEKLY_HOURS
    return max(3, min(45, hours))


def _is_trigger_suppressed_by_dismissal(
    *,
    dismissed_rows: Sequence[RoadmapAdaptation],
    skill_keys: Set[str],
    trigger_type: str,
    latest_event_id_by_skill: Dict[str, int],
) -> bool:
    """Suppress a dismissed trigger until strictly newer evidence arrives for an affected skill."""
    for row in dismissed_rows:
        proposal = row.proposal or {}
        d_skills = {str(s) for s in (proposal.get("affectedSkills") or [])}
        d_triggers = {str(t) for t in (proposal.get("triggerTypes") or [row.trigger_type])}
        if trigger_type not in d_triggers:
            continue
        overlap = skill_keys & d_skills
        if not overlap and skill_keys:
            continue
        max_dismissed_ev = max((int(eid) for eid in (row.trigger_event_ids or [])), default=0)
        check_keys = overlap or skill_keys
        has_new_evidence = any(
            latest_event_id_by_skill.get(k, 0) > max_dismissed_ev for k in check_keys
        )
        if not has_new_evidence:
            return True
    return False


def _core_missing_skill_keys(analysis: Dict[str, Any]) -> Set[str]:
    skills_block = analysis.get("skills") if isinstance(analysis.get("skills"), dict) else {}
    missing = skills_block.get("missing") if isinstance(skills_block.get("missing"), list) else []
    keys: Set[str] = set()
    for item in missing:
        if isinstance(item, dict) and str(item.get("priority") or "") in ("Core", "High"):
            k = normalize_skill_key(str(item.get("name") or ""))
            if k:
                keys.add(k)
    return keys


def _has_interview_clarity_or_depth_gap(events: Sequence[SkillEvidenceEvent]) -> bool:
    for ev in events:
        if ev.source_type != "interview":
            continue
        metrics = ev.sub_metrics or {}
        avg_corr = metrics.get("avgCorrectness")
        avg_clar = metrics.get("avgClarity")
        avg_depth = metrics.get("avgDepth")
        if (
            isinstance(avg_corr, (int, float))
            and avg_corr >= 70
            and (
                (isinstance(avg_clar, (int, float)) and avg_clar < 60)
                or (isinstance(avg_depth, (int, float)) and avg_depth < 60)
            )
        ):
            return True
    return False


def map_adaptation(row: RoadmapAdaptation) -> Dict[str, Any]:
    """Serialize a RoadmapAdaptation row without exposing internal user/auth IDs."""
    return {
        "id": row.id,
        "baseRoadmapId": row.base_roadmap_id,
        "resultRoadmapId": row.result_roadmap_id,
        "status": row.status,
        "triggerType": row.trigger_type,
        "triggerSignature": row.trigger_signature,
        "triggerEventIds": [int(i) for i in (row.trigger_event_ids or [])],
        "proposal": dict(row.proposal or {}),
        "usedLlm": bool(row.used_llm),
        "createdAt": row.created_at.isoformat(),
        "resolvedAt": row.resolved_at.isoformat() if row.resolved_at else None,
    }


def _find_mutable_week_indices(
    roadmap_weeks: List[Dict[str, Any]],
    locked_week_statuses: Dict[str, str],
    locked_completed_keys: Set[str],
) -> List[int]:
    indices: List[int] = []
    for idx, week in enumerate(roadmap_weeks):
        wn = str(week.get("weekNumber"))
        if locked_week_statuses.get(wn) == "completed":
            continue
        tasks = week.get("tasks") or []
        if tasks and all(str(t.get("id") or "") in locked_completed_keys for t in tasks):
            continue
        indices.append(idx)
    return indices


def _build_adaptation_plan(
    *,
    db: Session,
    user_id: int,
    active_roadmap: CareerRoadmap,
    skills: Sequence[SkillProgressionSummary],
    dismissed_rows: Sequence[RoadmapAdaptation],
    now: datetime,
) -> Optional[Dict[str, Any]]:
    """Deterministically inspect progression + active roadmap to build a concrete edit plan."""
    analysis = active_roadmap.analysis if isinstance(active_roadmap.analysis, dict) else {}
    weeks = analysis.get("roadmap") if isinstance(analysis.get("roadmap"), list) else []
    if not weeks:
        return None

    locked_completed_keys, locked_week_statuses, _orig_ts = load_milestone_completion_locks(
        db, roadmap_id=active_roadmap.id, user_id=user_id
    )
    mutable_week_idxs = _find_mutable_week_indices(
        weeks, locked_week_statuses, locked_completed_keys
    )
    if not mutable_week_idxs:
        return None

    used_ids: Set[str] = {
        str(t.get("id") or "")
        for w in weeks
        for t in (w.get("tasks") or [])
        if str(t.get("id") or "")
    }
    core_keys = _core_missing_skill_keys(analysis)
    weekly_hours = _get_weekly_hours(db, user_id)

    # Preload latest events per skill with real evidence (owner-scoped)
    ev_by_skill: Dict[str, List[SkillEvidenceEvent]] = {}
    latest_ev_id_by_skill: Dict[str, int] = {}
    for s in skills:
        if s.evidenceBasis == "self_only":
            continue
        evs = list_user_evidence_events(db, user_id=user_id, skill_key=s.skillKey, limit=5)
        if evs:
            ev_by_skill[s.skillKey] = evs
            latest_ev_id_by_skill[s.skillKey] = max(e.id for e in evs)

    def _find_target_week_for_skill(skill: SkillProgressionSummary) -> Optional[int]:
        for idx in mutable_week_idxs:
            week = weeks[idx]
            if _week_mentions_skill(week, skill.skillName, skill.skillKey):
                return idx
            for t in week.get("tasks") or []:
                if (
                    str(t.get("id") or "") not in locked_completed_keys
                    and _task_mentions_skill(t, skill.skillName, skill.skillKey)
                ):
                    return idx
        # Fallback to earliest unstarted mutable week (or first mutable week)
        for idx in mutable_week_idxs:
            if locked_week_statuses.get(str(weeks[idx].get("weekNumber"))) != "in_progress":
                return idx
        return mutable_week_idxs[0]

    trigger_types: List[str] = []
    affected_skills: Set[str] = set()
    trigger_event_ids: Set[int] = set()
    rationale_parts: List[str] = []
    evidence_summary_parts: List[str] = []
    added_tasks: List[Dict[str, Any]] = []
    modified_tasks: List[Dict[str, Any]] = []
    deprioritized_tasks: List[Dict[str, Any]] = []
    reprioritized_weeks: Set[int] = set()
    repace_requested = False

    weak_priority_skills = [
        s for s in skills if s.state in ("persistent_weakness", "declining")
    ]

    # Track already-modified task IDs so multiple rules do not collide on the same task
    touched_task_ids: Set[str] = set()

    # ── 1. add_practice (persistent_weakness) ──
    for s in skills:
        if s.state != "persistent_weakness":
            continue
        if _is_trigger_suppressed_by_dismissal(
            dismissed_rows=dismissed_rows,
            skill_keys={s.skillKey},
            trigger_type="add_practice",
            latest_event_id_by_skill=latest_ev_id_by_skill,
        ):
            continue
        w_idx = _find_target_week_for_skill(s)
        if w_idx is None:
            continue
        week_num = int(weeks[w_idx].get("weekNumber") or (w_idx + 1))
        task_id = _unique_task_id(f"adapt-prac-{s.skillKey}-w{week_num}", used_ids)
        score_desc = (
            f"assessment avg {s.assessmentAvg}%"
            if s.assessmentAvg is not None
            else f"supporting interview avg {s.interviewAvg}%"
        )
        added_tasks.append(
            {
                "id": task_id,
                "weekNumber": week_num,
                "skillKey": s.skillKey,
                "skillName": s.skillName,
                "title": f"Targeted {s.skillName} Practice & Quiz Retry",
                "detail": (
                    f"Reinforce weak fundamentals in {s.skillName} ({score_desc}). "
                    f"Complete 2–3 focused drills, review mistakes, then retake a {s.skillName} assessment."
                ),
                "category": "Practice",
                "estimatedHours": 2,
                "whyItMatters": f"Recent evidence shows repeated difficulty with {s.skillName}.",
                "practiceMethod": "Solve targeted drills and document error patterns.",
                "successCriteria": f"Score >= 70% on a follow-up {s.skillName} assessment.",
                "nextStep": f"Proceed to applied {s.skillName} tasks in your roadmap.",
            }
        )
        trigger_types.append("add_practice")
        affected_skills.add(s.skillKey)
        trigger_event_ids.update(e.id for e in ev_by_skill.get(s.skillKey, []))
        reprioritized_weeks.add(week_num)
        evidence_summary_parts.append(f"{s.skillName}: persistent weakness ({score_desc})")
        rationale_parts.append(
            f"Added targeted {s.skillName} practice to Week {week_num} because recent evidence ({score_desc}) shows a persistent gap."
        )

    # ── 2. add_revision (declining OR stale mastered w/ weak interview OR clarity/depth gap) ──
    for s in skills:
        evs = ev_by_skill.get(s.skillKey, [])
        is_declining = s.state == "declining"
        is_stale_mastered = (
            s.state == "mastered"
            and s.daysSinceLastEvidence is not None
            and s.daysSinceLastEvidence > STALE_REVISION_DAYS
            and s.interviewAvg is not None
            and s.interviewAvg < 70
        )
        is_articulation_gap = (
            s.assessmentCount >= 1
            and s.interviewCount >= 1
            and _has_interview_clarity_or_depth_gap(evs)
        )
        if not (is_declining or is_stale_mastered or is_articulation_gap):
            continue
        if _is_trigger_suppressed_by_dismissal(
            dismissed_rows=dismissed_rows,
            skill_keys={s.skillKey},
            trigger_type="add_revision",
            latest_event_id_by_skill=latest_ev_id_by_skill,
        ):
            continue
        w_idx = _find_target_week_for_skill(s)
        if w_idx is None:
            continue
        week_num = int(weeks[w_idx].get("weekNumber") or (w_idx + 1))
        task_id = _unique_task_id(f"adapt-rev-{s.skillKey}-w{week_num}", used_ids)
        if is_articulation_gap and not is_declining:
            reason_lbl = "interview clarity/depth lagged technical correctness"
            title = f"{s.skillName} Trade-off & Explanation Drill"
            detail = (
                f"Your {s.skillName} correctness is solid, but interview clarity or depth scored below 60%. "
                "Practice explaining design trade-offs out loud using Context -> Approach -> Trade-offs -> Outcome."
            )
            hours = 1
        elif is_stale_mastered:
            reason_lbl = f"no evidence in {s.daysSinceLastEvidence} days with interview avg {s.interviewAvg}%"
            title = f"{s.skillName} Refresher Review"
            detail = (
                f"Refresh key {s.skillName} concepts ({reason_lbl}) with a timed recall session."
            )
            hours = 1
        else:
            delta_txt = f" ({s.deltaPoints:+d} pts)" if s.deltaPoints is not None else ""
            reason_lbl = f"declining assessment trend{delta_txt}"
            title = f"{s.skillName} Targeted Revision Drill"
            detail = (
                f"Address recent regression in {s.skillName}{delta_txt}. "
                "Review missed concepts and complete a short checkpoint exercise."
            )
            hours = 2

        added_tasks.append(
            {
                "id": task_id,
                "weekNumber": week_num,
                "skillKey": s.skillKey,
                "skillName": s.skillName,
                "title": title,
                "detail": detail,
                "category": "Practice",
                "estimatedHours": hours,
                "whyItMatters": f"Revision triggered because {reason_lbl}.",
                "practiceMethod": "Timed active recall and mistake-log review.",
                "successCriteria": f"Recover consistent performance (>= 75%) on {s.skillName}.",
                "nextStep": f"Resume your upcoming {s.skillName} milestones.",
            }
        )
        trigger_types.append("add_revision")
        affected_skills.add(s.skillKey)
        trigger_event_ids.update(e.id for e in evs)
        reprioritized_weeks.add(week_num)
        evidence_summary_parts.append(f"{s.skillName}: revision needed ({reason_lbl})")
        rationale_parts.append(
            f"Added {hours}h {s.skillName} revision in Week {week_num} ({reason_lbl})."
        )

    # ── 3. advance_topic (mastered skill still having foundational incomplete Learn task) ──
    for s in skills:
        if s.state != "mastered":
            continue
        if _is_trigger_suppressed_by_dismissal(
            dismissed_rows=dismissed_rows,
            skill_keys={s.skillKey},
            trigger_type="advance_topic",
            latest_event_id_by_skill=latest_ev_id_by_skill,
        ):
            continue
        target_found = None
        for idx in mutable_week_idxs:
            week = weeks[idx]
            for task in week.get("tasks") or []:
                tid = str(task.get("id") or "")
                if not tid or tid in locked_completed_keys or tid in touched_task_ids:
                    continue
                if _task_mentions_skill(task, s.skillName, s.skillKey) and _is_foundational_task(task):
                    target_found = (idx, task)
                    break
            if target_found:
                break
        if not target_found:
            continue
        idx, orig_task = target_found
        tid = str(orig_task["id"])
        week_num = int(weeks[idx].get("weekNumber") or (idx + 1))
        touched_task_ids.add(tid)
        modified_tasks.append(
            {
                "id": tid,
                "weekNumber": week_num,
                "skillKey": s.skillKey,
                "skillName": s.skillName,
                "previousTitle": str(orig_task.get("title") or ""),
                "title": f"Applied {s.skillName}: Architecture & Trade-offs",
                "detail": (
                    f"You have already demonstrated mastery in {s.skillName} "
                    f"(assessment avg {s.assessmentAvg}% at {s.maxDifficulty}). "
                    f"Skip basic review and build a small real-world scenario exploring edge cases and trade-offs."
                ),
                "category": "Build",
                "estimatedHours": max(1, int(orig_task.get("estimatedHours") or 2)),
            }
        )
        trigger_types.append("advance_topic")
        affected_skills.add(s.skillKey)
        trigger_event_ids.update(e.id for e in ev_by_skill.get(s.skillKey, []))
        reprioritized_weeks.add(week_num)
        evidence_summary_parts.append(
            f"{s.skillName}: mastered ({s.assessmentAvg}% avg, {s.maxDifficulty})"
        )
        rationale_parts.append(
            f"Upgraded foundational task '{orig_task.get('title')}' in Week {week_num} to an applied {s.skillName} stretch task because assessments confirm mastery."
        )

    # ── 4. deprioritize (mastered >=2 assessments while weak/declining gap exists) ──
    if weak_priority_skills:
        for s in skills:
            if s.state != "mastered" or s.assessmentCount < 2:
                continue
            if _is_trigger_suppressed_by_dismissal(
                dismissed_rows=dismissed_rows,
                skill_keys={s.skillKey},
                trigger_type="deprioritize",
                latest_event_id_by_skill=latest_ev_id_by_skill,
            ):
                continue
            target_found = None
            for idx in mutable_week_idxs:
                week = weeks[idx]
                for task in week.get("tasks") or []:
                    tid = str(task.get("id") or "")
                    if not tid or tid in locked_completed_keys or tid in touched_task_ids:
                        continue
                    hours = int(task.get("estimatedHours") or 2)
                    if hours > 1 and _task_mentions_skill(task, s.skillName, s.skillKey):
                        target_found = (idx, task)
                        break
                if target_found:
                    break
            if not target_found:
                continue
            idx, orig_task = target_found
            tid = str(orig_task["id"])
            week_num = int(weeks[idx].get("weekNumber") or (idx + 1))
            orig_hours = int(orig_task.get("estimatedHours") or 2)
            touched_task_ids.add(tid)
            deprioritized_tasks.append(
                {
                    "id": tid,
                    "weekNumber": week_num,
                    "skillKey": s.skillKey,
                    "skillName": s.skillName,
                    "previousTitle": str(orig_task.get("title") or ""),
                    "title": f"[Optional · Quick Check] {str(orig_task.get('title') or s.skillName)}",
                    "previousHours": orig_hours,
                    "estimatedHours": 1,
                }
            )
            trigger_types.append("deprioritize")
            affected_skills.add(s.skillKey)
            trigger_event_ids.update(e.id for e in ev_by_skill.get(s.skillKey, []))
            reprioritized_weeks.add(week_num)
            focus_gap = weak_priority_skills[0].skillName
            evidence_summary_parts.append(
                f"{s.skillName}: mastered ({s.assessmentAvg}% across {s.assessmentCount} assessments); compressed to prioritize {focus_gap}"
            )
            rationale_parts.append(
                f"Compressed '{orig_task.get('title')}' in Week {week_num} from {orig_hours}h to 1h (optional) to free time for higher-priority gap {focus_gap}."
            )

    # ── 5. repace (>=2 Core/High persistent weaknesses OR >=2 stalled consecutive weeks w/ recent evidence) ──
    core_weak_skills = [
        s
        for s in skills
        if s.state == "persistent_weakness" and (s.skillKey in core_keys or not core_keys)
    ]
    stalled_consecutive = 0
    max_stalled_run = 0
    for idx in mutable_week_idxs:
        week = weeks[idx]
        tasks = week.get("tasks") or []
        done_cnt = sum(1 for t in tasks if str(t.get("id") or "") in locked_completed_keys)
        pct = (done_cnt / len(tasks)) if tasks else 0.0
        if pct < REPACE_COMPLETION_CEILING:
            stalled_consecutive += 1
            max_stalled_run = max(max_stalled_run, stalled_consecutive)
        else:
            stalled_consecutive = 0
    has_recent_evidence = any(
        s.daysSinceLastEvidence is not None and s.daysSinceLastEvidence <= RECENT_ACTIVITY_DAYS
        for s in skills
        if s.evidenceBasis != "self_only"
    )
    rm_created = active_roadmap.created_at
    if rm_created.tzinfo is None:
        rm_created = rm_created.replace(tzinfo=timezone.utc)
    roadmap_age_days = max(0, (now - rm_created.astimezone(timezone.utc)).days)
    is_stalled_old_roadmap = (
        max_stalled_run >= 2
        and has_recent_evidence
        and roadmap_age_days >= STALE_ROADMAP_MIN_DAYS
    )
    if (len(core_weak_skills) >= 2) or is_stalled_old_roadmap:
        repace_skills = {s.skillKey for s in core_weak_skills} or {
            s.skillKey
            for s in skills
            if s.evidenceBasis != "self_only"
            and s.daysSinceLastEvidence is not None
            and s.daysSinceLastEvidence <= RECENT_ACTIVITY_DAYS
        }
        if repace_skills and not _is_trigger_suppressed_by_dismissal(
            dismissed_rows=dismissed_rows,
            skill_keys=repace_skills,
            trigger_type="repace",
            latest_event_id_by_skill=latest_ev_id_by_skill,
        ):
            repace_requested = True
            trigger_types.append("repace")
            affected_skills.update(repace_skills)
            for rk in repace_skills:
                trigger_event_ids.update(e.id for e in ev_by_skill.get(rk, []))
            for idx in mutable_week_idxs:
                reprioritized_weeks.add(int(weeks[idx].get("weekNumber") or (idx + 1)))
            if len(core_weak_skills) >= 2:
                names = ", ".join(s.skillName for s in core_weak_skills[:3])
                evidence_summary_parts.append(
                    f"Pacing rebalance triggered: multiple persistent weaknesses ({names})"
                )
                rationale_parts.append(
                    f"Rebalanced incomplete weeks to keep load within {weekly_hours}h/week while addressing persistent weaknesses in {names}."
                )
            else:
                evidence_summary_parts.append(
                    f"Pacing rebalance triggered: {max_stalled_run} consecutive weeks below 35% completion"
                )
                rationale_parts.append(
                    f"Rebalanced incomplete weeks to stay within your {weekly_hours}h/week budget after {max_stalled_run} consecutive low-completion weeks."
                )

    # No-op suppression: if nothing concrete changed, emit NO proposal
    if not (added_tasks or modified_tasks or deprioritized_tasks or repace_requested):
        return None

    distinct_triggers = sorted(set(trigger_types))
    primary_trigger = distinct_triggers[0] if len(distinct_triggers) == 1 else "mixed"
    sorted_skills = sorted(affected_skills)
    sorted_event_ids = sorted(trigger_event_ids)
    signature = _compute_trigger_signature(
        base_roadmap_id=active_roadmap.id,
        trigger_types=distinct_triggers,
        affected_skill_keys=sorted_skills,
        trigger_event_ids=sorted_event_ids,
    )

    change_summary = rationale_parts[0][:240]
    if len(rationale_parts) > 1:
        change_summary = f"{len(rationale_parts)} adaptive updates: {'; '.join(p[:65] for p in rationale_parts[:2])}"[:240]

    return {
        "triggerType": primary_trigger,
        "triggerTypes": distinct_triggers,
        "triggerSignature": signature,
        "triggerEventIds": sorted_event_ids,
        "affectedSkills": sorted_skills,
        "evidenceSummary": evidence_summary_parts,
        "rationale": " ".join(rationale_parts),
        "changeSummary": change_summary,
        "preservedCompletedCount": len(locked_completed_keys),
        "addedTasks": added_tasks,
        "modifiedTasks": modified_tasks,
        "deprioritizedTasks": deprioritized_tasks,
        "reprioritizedWeeks": sorted(reprioritized_weeks),
        "repaceRequested": repace_requested,
        "weeklyHoursBudget": weekly_hours,
    }


def evaluate_and_propose_adaptation(
    db: Session,
    *,
    user: User,
    now: Optional[datetime] = None,
) -> Tuple[Optional[RoadmapAdaptation], bool, Optional[str]]:
    """Evaluate progression against active roadmap and create at most one pending proposal."""
    ref_now = now or _utc_now()
    active_roadmap = get_active_roadmap(db, user.id)
    if not active_roadmap:
        return None, False, "No active roadmap found. Generate a roadmap first."

    overview = get_user_skill_progressions(db, user_id=user.id, now=ref_now)
    dismissed_rows = list(
        db.scalars(
            select(RoadmapAdaptation).where(
                RoadmapAdaptation.user_id == user.id,
                RoadmapAdaptation.base_roadmap_id == active_roadmap.id,
                RoadmapAdaptation.status == "dismissed",
            )
        ).all()
    )

    plan = _build_adaptation_plan(
        db=db,
        user_id=user.id,
        active_roadmap=active_roadmap,
        skills=overview.skills,
        dismissed_rows=dismissed_rows,
        now=ref_now,
    )
    if plan is None:
        return None, False, "No actionable incomplete milestones affected by current evidence."

    # Signature deduplication against pending, applied, or dismissed proposals on this base version
    existing = db.scalar(
        select(RoadmapAdaptation).where(
            RoadmapAdaptation.user_id == user.id,
            RoadmapAdaptation.base_roadmap_id == active_roadmap.id,
            RoadmapAdaptation.trigger_signature == plan["triggerSignature"],
        )
    )
    if existing:
        return (
            existing if existing.status == "pending" else None,
            False,
            f"Adaptation proposal already {existing.status} for the current evidence set.",
        )

    # Single active pending proposal per base roadmap: supersede older unreviewed pending rows
    db.execute(
        update(RoadmapAdaptation)
        .where(
            RoadmapAdaptation.user_id == user.id,
            RoadmapAdaptation.base_roadmap_id == active_roadmap.id,
            RoadmapAdaptation.status == "pending",
        )
        .values(status="superseded", resolved_at=ref_now)
    )
    db.flush()

    proposal_payload = {k: v for k, v in plan.items() if k not in ("triggerSignature", "triggerEventIds", "triggerType")}
    record = RoadmapAdaptation(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        base_roadmap_id=active_roadmap.id,
        result_roadmap_id=None,
        status="pending",
        trigger_type=plan["triggerType"],
        trigger_signature=plan["triggerSignature"],
        trigger_event_ids=plan["triggerEventIds"],
        proposal=proposal_payload,
        used_llm=False,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record, True, None


def _scale_mutable_tasks_to_budget(
    tasks: List[Dict[str, Any]],
    locked_ids: Set[str],
    weekly_hours: int,
    *,
    strict_budget: bool = False,
) -> int:
    """Scale ONLY uncompleted mutable tasks to keep weekly load realistic.

    Completed/locked tasks are never modified.
    """
    locked_hours = sum(
        max(1, int(t.get("estimatedHours") or 1))
        for t in tasks
        if str(t.get("id") or "") in locked_ids
    )
    mutable = [t for t in tasks if str(t.get("id") or "") not in locked_ids]
    cap_total = weekly_hours if strict_budget else max(len(tasks), int(round(weekly_hours * 1.25)))
    mutable_cap = max(len(mutable), cap_total - locked_hours)

    if mutable:
        mutable_total = sum(max(1, int(t.get("estimatedHours") or 1)) for t in mutable)
        if mutable_total > mutable_cap:
            scale = mutable_cap / mutable_total
            for t in mutable:
                t["estimatedHours"] = max(
                    1, min(40, round(max(1, int(t.get("estimatedHours") or 1)) * scale))
                )
            mutable_total = sum(t["estimatedHours"] for t in mutable)
            while mutable_total > mutable_cap and any(t["estimatedHours"] > 1 for t in mutable):
                largest = max(mutable, key=lambda x: x["estimatedHours"])
                largest["estimatedHours"] -= 1
                mutable_total -= 1

    return sum(max(1, int(t.get("estimatedHours") or 1)) for t in tasks)


def _apply_deterministic_edits(
    *,
    base_analysis: Dict[str, Any],
    proposal: Dict[str, Any],
    locked_completed_keys: Set[str],
    weekly_hours: int,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Produce a deep-copied analysis with edits applied strictly to mutable tasks."""
    next_analysis = copy.deepcopy(base_analysis)
    weeks = next_analysis.get("roadmap") if isinstance(next_analysis.get("roadmap"), list) else []
    week_by_num = {
        int(w.get("weekNumber")): w
        for w in weeks
        if isinstance(w, dict) and isinstance(w.get("weekNumber"), (int, float))
    }
    editable_tasks_for_polish: List[Dict[str, Any]] = []

    # 1. Modify foundational tasks (advance_topic)
    for mod in proposal.get("modifiedTasks") or []:
        tid = str(mod.get("id") or "")
        if not tid or tid in locked_completed_keys:
            continue
        week = week_by_num.get(int(mod.get("weekNumber") or 0))
        if not week:
            continue
        for task in week.get("tasks") or []:
            if str(task.get("id") or "") == tid and tid not in locked_completed_keys:
                task["title"] = str(mod.get("title") or task.get("title"))
                task["detail"] = str(mod.get("detail") or task.get("detail"))
                task["category"] = str(mod.get("category") or task.get("category"))
                task["estimatedHours"] = max(1, int(mod.get("estimatedHours") or task.get("estimatedHours") or 1))
                editable_tasks_for_polish.append(task)
                break

    # 2. Compress/deprioritize mastered tasks
    for dep in proposal.get("deprioritizedTasks") or []:
        tid = str(dep.get("id") or "")
        if not tid or tid in locked_completed_keys:
            continue
        week = week_by_num.get(int(dep.get("weekNumber") or 0))
        if not week:
            continue
        for task in week.get("tasks") or []:
            if str(task.get("id") or "") == tid and tid not in locked_completed_keys:
                task["title"] = str(dep.get("title") or task.get("title"))
                task["estimatedHours"] = max(1, int(dep.get("estimatedHours") or 1))
                break

    # 3. Insert newly authored practice/revision tasks
    for add in proposal.get("addedTasks") or []:
        week = week_by_num.get(int(add.get("weekNumber") or 0))
        if not week:
            continue
        tasks_list = week.setdefault("tasks", [])
        existing_ids = {str(t.get("id") or "") for t in tasks_list}
        tid = str(add.get("id") or "")
        if not tid or tid in locked_completed_keys or tid in existing_ids:
            continue
        new_task = {
            "id": tid,
            "title": str(add.get("title") or "Targeted Practice"),
            "detail": str(add.get("detail") or ""),
            "estimatedHours": max(1, int(add.get("estimatedHours") or 2)),
            "category": str(add.get("category") or "Practice"),
            "whyItMatters": add.get("whyItMatters"),
            "practiceMethod": add.get("practiceMethod"),
            "successCriteria": add.get("successCriteria"),
            "nextStep": add.get("nextStep"),
        }
        # Insert before incomplete tasks so priority gaps come first while preserving completed order
        insert_pos = next(
            (i for i, t in enumerate(tasks_list) if str(t.get("id") or "") not in locked_completed_keys),
            len(tasks_list),
        )
        tasks_list.insert(insert_pos, new_task)
        editable_tasks_for_polish.append(new_task)

    # 4. Enforce weekly-hour budget strictly on mutable tasks
    strict_repace = bool(proposal.get("repaceRequested"))
    for week in weeks:
        if not isinstance(week, dict):
            continue
        tasks_list = week.get("tasks") or []
        week["estimatedHours"] = _scale_mutable_tasks_to_budget(
            tasks_list,
            locked_completed_keys,
            weekly_hours,
            strict_budget=strict_repace,
        )

    next_analysis["generatedAt"] = _utc_now().isoformat()
    return next_analysis, editable_tasks_for_polish


def _polish_new_tasks_with_gemini(
    *,
    editable_tasks: List[Dict[str, Any]],
    rationale: str,
    target_roles: List[str],
    client=None,
) -> Tuple[bool, bool]:
    """Optionally polish wording of ONLY newly added/modified mutable tasks (max 1 Gemini call).

    Returns `(used_llm, fallback_used)`. Never mutates IDs, categories, weeks, or hours.
    """
    if not editable_tasks:
        return False, False
    allowlist = {str(t["id"]): t for t in editable_tasks if t.get("id")}
    lines = [
        f"- id={t['id']} | title={t['title']} | detail={t['detail']}"
        for t in editable_tasks[:8]
    ]
    prompt = (
        f"Polish the titles and concise actionable descriptions for these newly adapted roadmap tasks "
        f"(target roles: {', '.join(target_roles) or 'Software Engineer'}).\n"
        f"Adaptation context: {rationale}\n\n"
        "TASKS:\n" + "\n".join(lines) + "\n\n"
        "RULES: Return the exact same `taskId` values. Keep wording practical, encouraging, and grounded. "
        "Do NOT invent user experience or make guaranteed job/salary claims."
    )
    try:
        polished = generate_structured_json(
            contents=prompt,
            system_instruction="You refine concise learning task descriptions without changing task scope or IDs.",
            response_model=_TaskPolishPayload,
            client=client,
        )
        applied_any = False
        for item in polished.tasks:
            target = allowlist.get(item.taskId)
            if not target:
                continue
            target["title"] = item.title.strip()[:120]
            target["detail"] = item.detail.strip()[:400]
            applied_any = True
        return applied_any, (not applied_any)
    except Exception:
        return False, True


def apply_adaptation(
    db: Session,
    *,
    user: User,
    adaptation_id: int,
    use_ai_polish: bool = False,
    client=None,
) -> Dict[str, Any]:
    """Transactionally apply a user-approved pending adaptation with full progress preservation."""
    stmt = select(RoadmapAdaptation).where(
        RoadmapAdaptation.id == adaptation_id,
        RoadmapAdaptation.user_id == user.id,
    )
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    adaptation = db.scalar(stmt)
    if not adaptation:
        raise AdaptationNotFoundError("Adaptation recommendation not found.")
    if adaptation.status != "pending":
        raise AdaptationConflictError(
            f"Adaptation recommendation cannot be applied (status: {adaptation.status})."
        )

    active_roadmap = get_active_roadmap(db, user.id)
    if not active_roadmap or active_roadmap.id != adaptation.base_roadmap_id:
        raise AdaptationConflictError(
            "Adaptation recommendation is stale because its base roadmap is no longer active."
        )

    proposal = dict(adaptation.proposal or {})
    weekly_hours = int(proposal.get("weeklyHoursBudget") or _get_weekly_hours(db, user.id))

    locked_completed_keys, locked_week_statuses, original_completed_at = (
        load_milestone_completion_locks(
            db, roadmap_id=active_roadmap.id, user_id=user.id
        )
    )

    next_analysis, editable_tasks = _apply_deterministic_edits(
        base_analysis=active_roadmap.analysis,
        proposal=proposal,
        locked_completed_keys=locked_completed_keys,
        weekly_hours=weekly_hours,
    )

    # Optional Gemini polish runs strictly BEFORE the atomic DB commit step
    used_llm = False
    fallback_used = False
    if use_ai_polish and editable_tasks:
        used_llm, fallback_used = _polish_new_tasks_with_gemini(
            editable_tasks=editable_tasks,
            rationale=str(proposal.get("rationale") or ""),
            target_roles=list(active_roadmap.target_roles or []),
            client=client,
        )

    # Re-verify weekly-hour budget strictly on mutable tasks after optional polish
    strict_repace = bool(proposal.get("repaceRequested"))
    for week in next_analysis.get("roadmap") or []:
        if isinstance(week, dict):
            week["estimatedHours"] = _scale_mutable_tasks_to_budget(
                week.get("tasks") or [],
                locked_completed_keys,
                weekly_hours,
                strict_budget=strict_repace,
            )

    change_summary = str(proposal.get("changeSummary") or "Applied adaptive roadmap update")[:240]
    adaptation_reason = {
        "adaptationId": adaptation.id,
        "triggerType": adaptation.trigger_type,
        "triggerTypes": proposal.get("triggerTypes") or [adaptation.trigger_type],
        "affectedSkills": proposal.get("affectedSkills") or [],
        "evidenceSummary": proposal.get("evidenceSummary") or [],
        "rationale": proposal.get("rationale") or change_summary,
        "addedTasksCount": len(proposal.get("addedTasks") or []),
        "modifiedTasksCount": len(proposal.get("modifiedTasks") or []),
        "deprioritizedTasksCount": len(proposal.get("deprioritizedTasks") or []),
        "reprioritizedWeeks": proposal.get("reprioritizedWeeks") or [],
        "preservedCompletedCount": len(locked_completed_keys),
        "usedLlm": used_llm,
        "fallbackUsed": fallback_used,
    }

    now = _utc_now()
    try:
        new_roadmap = create_roadmap_snapshot(
            db,
            user=user,
            analysis_dict=next_analysis,
            source="adaptive",
            title=active_roadmap.title,
            target_roles=list(active_roadmap.target_roles or []),
            assessment_id=active_roadmap.assessment_id,
            parent_roadmap_id=active_roadmap.id,
            change_summary=change_summary,
            adaptation_reason=adaptation_reason,
            completed_ids=locked_completed_keys,
            milestone_statuses=locked_week_statuses,
            preserved_completed_at=original_completed_at,
        )

        # Atomic conditional transition guarantees zero concurrent double-application
        upd = db.execute(
            update(RoadmapAdaptation)
            .where(
                RoadmapAdaptation.id == adaptation.id,
                RoadmapAdaptation.user_id == user.id,
                RoadmapAdaptation.status == "pending",
            )
            .values(
                status="applied",
                result_roadmap_id=new_roadmap.id,
                used_llm=used_llm,
                resolved_at=now,
            )
        )
        if upd.rowcount != 1:
            db.rollback()
            raise AdaptationConflictError(
                "Adaptation recommendation was already resolved by another request."
            )

        new_milestones = list(
            db.scalars(
                select(RoadmapMilestone).where(
                    RoadmapMilestone.roadmap_id == new_roadmap.id,
                    RoadmapMilestone.user_id == user.id,
                )
            ).all()
        )
        sync_career_analyses_cache(
            db,
            user_id=user.id,
            roadmap=new_roadmap,
            milestones=new_milestones,
        )
        analysis_row = db.scalar(
            select(CareerAnalysis).where(CareerAnalysis.user_id == user.id)
        )
        if analysis_row:
            analysis_row.last_update_banner_json = json_dumps(
                {
                    "summary": change_summary,
                    "source": "adaptive",
                    "unseen": True,
                }
            )

        log_activity(
            db,
            user.id,
            "roadmap",
            "Applied adaptive roadmap update",
            change_summary,
        )
        record_progress_snapshot(db, user.id)
        db.commit()
    except AdaptationConflictError:
        raise
    except Exception:
        db.rollback()
        raise

    db.refresh(adaptation)
    return {
        "recommendation": map_adaptation(adaptation),
        "roadmapId": new_roadmap.id,
        "changeSummary": change_summary,
        "adaptationReason": adaptation_reason,
        "usedLlm": used_llm,
        "fallbackUsed": fallback_used,
    }


def dismiss_adaptation(
    db: Session,
    *,
    user_id: int,
    adaptation_id: int,
) -> Dict[str, Any]:
    """Mark a pending proposal as dismissed so identical evidence does not re-trigger it."""
    adaptation = db.scalar(
        select(RoadmapAdaptation).where(
            RoadmapAdaptation.id == adaptation_id,
            RoadmapAdaptation.user_id == user_id,
        )
    )
    if not adaptation:
        raise AdaptationNotFoundError("Adaptation recommendation not found.")
    if adaptation.status != "pending":
        raise AdaptationConflictError(
            f"Adaptation recommendation cannot be dismissed (status: {adaptation.status})."
        )

    now = _utc_now()
    upd = db.execute(
        update(RoadmapAdaptation)
        .where(
            RoadmapAdaptation.id == adaptation.id,
            RoadmapAdaptation.user_id == user_id,
            RoadmapAdaptation.status == "pending",
        )
        .values(status="dismissed", resolved_at=now)
    )
    if upd.rowcount != 1:
        db.rollback()
        raise AdaptationConflictError(
            "Adaptation recommendation was already resolved by another request."
        )
    db.commit()
    db.refresh(adaptation)
    return {"recommendation": map_adaptation(adaptation)}


def list_adaptations(
    db: Session,
    *,
    user_id: int,
    include_resolved: bool = False,
) -> Dict[str, Any]:
    """List pending (and optionally recently resolved) adaptations for the authenticated user."""
    active_roadmap = get_active_roadmap(db, user_id)
    stmt = select(RoadmapAdaptation).where(RoadmapAdaptation.user_id == user_id)
    if not include_resolved:
        stmt = stmt.where(RoadmapAdaptation.status == "pending")
    stmt = stmt.order_by(desc(RoadmapAdaptation.created_at), desc(RoadmapAdaptation.id)).limit(30)
    rows = list(db.scalars(stmt).all())
    return {
        "recommendations": [map_adaptation(r) for r in rows],
        "activeRoadmapId": active_roadmap.id if active_roadmap else None,
    }
