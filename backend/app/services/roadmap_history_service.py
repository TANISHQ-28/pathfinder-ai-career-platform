"""Persistence & ownership-safe sync for career assessments, saved roadmaps, and milestones.

All queries explicitly scope by `user_id` because FastAPI's direct PostgreSQL connection
may bypass Supabase Row Level Security (RLS).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from sqlalchemy import desc, select, update
from sqlalchemy.orm import Session

from app.models.entities import (
    CareerAnalysis,
    CareerAssessment,
    CareerRoadmap,
    RoadmapMilestone,
    User,
)
from app.utils.json_helpers import clamp_pct, json_dumps


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _derive_roadmap_title(target_roles: List[str], analysis_dict: Dict[str, Any]) -> str:
    if target_roles:
        primary = ", ".join(target_roles[:2])
        if len(target_roles) > 2:
            primary += f" +{len(target_roles) - 2}"
        return f"{primary} Roadmap"
    audit = analysis_dict.get("momentumAudit")
    if isinstance(audit, dict) and str(audit.get("headline") or "").strip():
        return str(audit["headline"]).strip()[:120]
    return "Personalized Career Roadmap"


def create_assessment_snapshot(
    db: Session,
    *,
    user: User,
    responses: Dict[str, Any],
    analysis_dict: Dict[str, Any],
    target_roles: List[str],
    weekly_hours: int,
    timeline_weeks: int,
) -> CareerAssessment:
    """Append an immutable snapshot of a user's diagnostic career assessment & AI summary."""
    skills = analysis_dict.get("skills") if isinstance(analysis_dict.get("skills"), dict) else {}
    existing_skills = skills.get("existing") if isinstance(skills.get("existing"), list) else []
    missing_skills = skills.get("missing") if isinstance(skills.get("missing"), list) else []
    audit = (
        analysis_dict.get("momentumAudit")
        if isinstance(analysis_dict.get("momentumAudit"), dict)
        else {}
    )
    paths = (
        analysis_dict.get("recommendedPaths")
        if isinstance(analysis_dict.get("recommendedPaths"), list)
        else []
    )
    result_summary = {
        "headline": audit.get("headline", ""),
        "honestVerdict": audit.get("honestVerdict", ""),
        "recommendedPathTitles": [
            str(p.get("title", "")) for p in paths if isinstance(p, dict) and p.get("title")
        ],
        "existingSkillsCount": len(existing_skills),
        "missingSkillsCount": len(missing_skills),
        "roadmapWeeksCount": len(analysis_dict.get("roadmap") or []),
    }

    safe_hours = max(1, min(168, int(weekly_hours or 12)))
    safe_weeks = max(1, min(104, int(timeline_weeks or 6)))

    snapshot = CareerAssessment(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        responses=responses,
        result_summary=result_summary,
        target_roles=list(target_roles),
        weekly_hours=safe_hours,
        timeline_weeks=safe_weeks,
    )
    db.add(snapshot)
    db.flush()
    return snapshot


def _build_milestone_rows(
    *,
    roadmap: CareerRoadmap,
    user: User,
    analysis_dict: Dict[str, Any],
    completed_ids: set[str],
    week_statuses: Dict[str, str],
    preserved_completed_at: Optional[Dict[str, datetime]] = None,
) -> List[RoadmapMilestone]:
    now = _utc_now()
    preserved_ts = preserved_completed_at or {}
    rows: List[RoadmapMilestone] = []
    seen_keys: set[str] = set()

    for week in analysis_dict.get("roadmap") or []:
        if not isinstance(week, dict):
            continue
        week_num = week.get("weekNumber")
        week_num_int = int(week_num) if isinstance(week_num, (int, float)) else None
        if week_num_int is not None:
            week_key = f"week:{week_num_int}"
            if week_key not in seen_keys:
                seen_keys.add(week_key)
                raw_status = week_statuses.get(str(week_num_int), "not_started")
                if raw_status not in ("not_started", "in_progress", "completed"):
                    raw_status = "not_started"
                is_done = raw_status == "completed"
                rows.append(
                    RoadmapMilestone(
                        roadmap_id=roadmap.id,
                        user_id=user.id,
                        auth_user_id=user.auth_user_id,
                        week_number=week_num_int,
                        milestone_key=week_key,
                        milestone_type="week",
                        title=str(week.get("title") or f"Week {week_num_int}"),
                        detail=str(week.get("milestoneOutcome") or week.get("focusArea") or ""),
                        category=str(week.get("focusArea") or "") or None,
                        estimated_hours=int(week["estimatedHours"])
                        if isinstance(week.get("estimatedHours"), (int, float))
                        else None,
                        status=raw_status,
                        is_completed=is_done,
                        completed_at=(preserved_ts.get(week_key) or now) if is_done else None,
                    )
                )

        for task in week.get("tasks") or []:
            if not isinstance(task, dict):
                continue
            task_id = str(task.get("id") or "").strip()
            if not task_id or task_id in seen_keys:
                continue
            seen_keys.add(task_id)
            is_done = task_id in completed_ids
            rows.append(
                RoadmapMilestone(
                    roadmap_id=roadmap.id,
                    user_id=user.id,
                    auth_user_id=user.auth_user_id,
                    week_number=week_num_int,
                    milestone_key=task_id,
                    milestone_type="task",
                    title=str(task.get("title") or task_id),
                    detail=str(task.get("detail") or ""),
                    category=str(task.get("category") or "") or None,
                    estimated_hours=int(task["estimatedHours"])
                    if isinstance(task.get("estimatedHours"), (int, float))
                    else None,
                    status="completed" if is_done else "not_started",
                    is_completed=is_done,
                    completed_at=(preserved_ts.get(task_id) or now) if is_done else None,
                )
            )

    for proj in analysis_dict.get("projects") or []:
        if not isinstance(proj, dict):
            continue
        proj_title = str(proj.get("title") or "Portfolio Project")
        for ms in proj.get("milestones") or []:
            if not isinstance(ms, dict):
                continue
            ms_id = str(ms.get("id") or "").strip()
            if not ms_id or ms_id in seen_keys:
                continue
            seen_keys.add(ms_id)
            is_done = ms_id in completed_ids
            rows.append(
                RoadmapMilestone(
                    roadmap_id=roadmap.id,
                    user_id=user.id,
                    auth_user_id=user.auth_user_id,
                    week_number=None,
                    milestone_key=ms_id,
                    milestone_type="project_milestone",
                    title=str(ms.get("text") or ms_id),
                    detail=proj_title,
                    category="Project",
                    estimated_hours=None,
                    status="completed" if is_done else "not_started",
                    is_completed=is_done,
                    completed_at=(preserved_ts.get(ms_id) or now) if is_done else None,
                )
            )

    return rows


def create_roadmap_snapshot(
    db: Session,
    *,
    user: User,
    analysis_dict: Dict[str, Any],
    source: str = "diagnosis",
    title: Optional[str] = None,
    target_roles: Optional[List[str]] = None,
    assessment_id: Optional[int] = None,
    parent_roadmap_id: Optional[int] = None,
    change_summary: Optional[str] = None,
    adaptation_reason: Optional[Dict[str, Any]] = None,
    completed_ids: Optional[Iterable[str]] = None,
    milestone_statuses: Optional[Dict[str, str]] = None,
    preserved_completed_at: Optional[Dict[str, datetime]] = None,
) -> CareerRoadmap:
    """Persist a new active career roadmap version and materialize normalized milestones.

    Never mutates prior roadmap content or milestone rows; each version receives fresh
    primary keys while optionally preserving original `completed_at` timestamps.
    """
    roles = list(target_roles or [])
    safe_source = (
        source if source in ("diagnosis", "customization", "mentor", "adaptive") else "diagnosis"
    )

    # Resolve previous active roadmap for automatic parent lineage if not explicitly supplied
    resolved_parent_id = parent_roadmap_id
    if resolved_parent_id is None:
        prev_active = get_active_roadmap(db, user.id)
        if prev_active is not None:
            resolved_parent_id = prev_active.id

    # Deactivate any previously active roadmap for THIS user only (respects partial unique index)
    db.execute(
        update(CareerRoadmap)
        .where(CareerRoadmap.user_id == user.id, CareerRoadmap.is_active.is_(True))
        .values(is_active=False, updated_at=_utc_now())
    )
    db.flush()

    roadmap = CareerRoadmap(
        user_id=user.id,
        auth_user_id=user.auth_user_id,
        assessment_id=assessment_id,
        parent_roadmap_id=resolved_parent_id,
        title=(title or _derive_roadmap_title(roles, analysis_dict)).strip()[:160],
        target_roles=roles,
        analysis=analysis_dict,
        source=safe_source,
        change_summary=change_summary.strip()[:500] if change_summary else None,
        adaptation_reason=adaptation_reason,
        is_active=True,
    )
    db.add(roadmap)
    db.flush()

    milestone_rows = _build_milestone_rows(
        roadmap=roadmap,
        user=user,
        analysis_dict=analysis_dict,
        completed_ids={str(cid) for cid in (completed_ids or [])},
        week_statuses=dict(milestone_statuses or {}),
        preserved_completed_at=preserved_completed_at,
    )
    if milestone_rows:
        db.add_all(milestone_rows)
        db.flush()

    return roadmap


def load_milestone_completion_locks(
    db: Session,
    *,
    roadmap_id: int,
    user_id: int,
) -> tuple[set[str], Dict[str, str], Dict[str, datetime]]:
    """Load immutable completion locks and original `completed_at` timestamps for an owned roadmap."""
    rows = list(
        db.scalars(
            select(RoadmapMilestone).where(
                RoadmapMilestone.roadmap_id == roadmap_id,
                RoadmapMilestone.user_id == user_id,
            )
        ).all()
    )
    locked_completed_keys: set[str] = set()
    locked_week_statuses: Dict[str, str] = {}
    original_completed_at: Dict[str, datetime] = {}

    for row in rows:
        if row.milestone_type == "week" and row.week_number is not None:
            locked_week_statuses[str(row.week_number)] = row.status
        if row.is_completed or row.status == "completed":
            locked_completed_keys.add(row.milestone_key)
            if row.completed_at is not None:
                original_completed_at[row.milestone_key] = row.completed_at

    return locked_completed_keys, locked_week_statuses, original_completed_at


def enforce_locked_completed_milestones(
    base_analysis: Dict[str, Any],
    next_analysis: Dict[str, Any],
    locked_completed_keys: set[str],
) -> tuple[Dict[str, Any], list[str]]:
    """Ensure completed tasks & project milestones retain original keys, content, and week assignment."""
    import copy

    merged = copy.deepcopy(next_analysis)
    if not locked_completed_keys:
        return merged, []

    next_weeks = merged.get("roadmap") if isinstance(merged.get("roadmap"), list) else []
    week_by_num: Dict[int, Dict[str, Any]] = {
        int(w.get("weekNumber")): w
        for w in next_weeks
        if isinstance(w, dict) and isinstance(w.get("weekNumber"), (int, float))
    }

    preserved_ids: list[str] = []

    for base_week in (base_analysis.get("roadmap") or []):
        if not isinstance(base_week, dict):
            continue
        week_num = base_week.get("weekNumber")
        if not isinstance(week_num, (int, float)):
            continue
        wn = int(week_num)
        locked_tasks = [
            copy.deepcopy(t)
            for t in (base_week.get("tasks") or [])
            if isinstance(t, dict) and str(t.get("id") or "") in locked_completed_keys
        ]
        if not locked_tasks:
            continue

        # Remove any altered copy of locked task IDs from other weeks so week assignment stays exact
        locked_ids_here = {str(t["id"]) for t in locked_tasks}
        for nw in next_weeks:
            if isinstance(nw, dict) and int(nw.get("weekNumber") or -1) != wn:
                nw["tasks"] = [
                    t for t in (nw.get("tasks") or [])
                    if str(t.get("id") or "") not in locked_ids_here
                ]

        target_week = week_by_num.get(wn)
        if target_week is None:
            target_week = copy.deepcopy(base_week)
            target_week["tasks"] = []
            next_weeks.append(target_week)
            week_by_num[wn] = target_week

        existing_tasks = target_week.get("tasks") if isinstance(target_week.get("tasks"), list) else []
        by_id = {str(t.get("id") or ""): i for i, t in enumerate(existing_tasks) if isinstance(t, dict)}
        for lt in locked_tasks:
            tid = str(lt["id"])
            if tid in by_id:
                existing_tasks[by_id[tid]] = lt
            else:
                existing_tasks.append(lt)
            preserved_ids.append(tid)
        target_week["tasks"] = existing_tasks

    if isinstance(merged.get("roadmap"), list):
        merged["roadmap"] = sorted(
            next_weeks,
            key=lambda w: int(w.get("weekNumber") or 0) if isinstance(w, dict) else 0,
        )

    # Preserve completed project milestones verbatim where matching project exists
    base_projects = base_analysis.get("projects") if isinstance(base_analysis.get("projects"), list) else []
    next_projects = merged.get("projects") if isinstance(merged.get("projects"), list) else []
    next_proj_by_id = {
        str(p.get("id") or ""): p for p in next_projects if isinstance(p, dict)
    }
    for bp in base_projects:
        if not isinstance(bp, dict):
            continue
        locked_ms = [
            copy.deepcopy(ms)
            for ms in (bp.get("milestones") or [])
            if isinstance(ms, dict) and str(ms.get("id") or "") in locked_completed_keys
        ]
        if not locked_ms:
            continue
        target_proj = next_proj_by_id.get(str(bp.get("id") or ""))
        if target_proj is None:
            continue
        ms_list = target_proj.get("milestones") if isinstance(target_proj.get("milestones"), list) else []
        ms_idx = {str(m.get("id") or ""): i for i, m in enumerate(ms_list) if isinstance(m, dict)}
        for lms in locked_ms:
            mid = str(lms["id"])
            if mid in ms_idx:
                ms_list[ms_idx[mid]] = lms
            else:
                ms_list.append(lms)
            preserved_ids.append(mid)
        target_proj["milestones"] = ms_list

    return merged, preserved_ids


def get_roadmap_lineage(
    db: Session,
    *,
    roadmap_id: int,
    user_id: int,
    max_depth: int = 50,
) -> Optional[List[Dict[str, Any]]]:
    """Return owner-scoped cycle-safe ancestor + descendant lineage chain for a roadmap."""
    target = db.scalar(
        select(CareerRoadmap).where(
            CareerRoadmap.id == roadmap_id,
            CareerRoadmap.user_id == user_id,
        )
    )
    if not target:
        return None

    all_owned = list(
        db.scalars(
            select(CareerRoadmap).where(CareerRoadmap.user_id == user_id)
        ).all()
    )
    by_id: Dict[int, CareerRoadmap] = {r.id: r for r in all_owned}
    children_map: Dict[Optional[int], List[CareerRoadmap]] = {}
    for r in all_owned:
        children_map.setdefault(r.parent_roadmap_id, []).append(r)

    # Walk upward to root ancestor (cycle-safe, bounded)
    ancestors: List[CareerRoadmap] = []
    seen_up: set[int] = set()
    cursor: Optional[CareerRoadmap] = target
    while cursor is not None and cursor.id not in seen_up and len(ancestors) < max_depth:
        seen_up.add(cursor.id)
        ancestors.append(cursor)
        cursor = by_id.get(cursor.parent_roadmap_id) if cursor.parent_roadmap_id else None
    ancestors.reverse()

    # Walk downward from target to capture descendants (cycle-safe, bounded)
    descendants: List[CareerRoadmap] = []
    seen_down: set[int] = set(seen_up)
    queue: List[CareerRoadmap] = sorted(
        children_map.get(target.id, []), key=lambda r: (r.created_at, r.id)
    )
    while queue and len(ancestors) + len(descendants) < max_depth:
        node = queue.pop(0)
        if node.id in seen_down:
            continue
        seen_down.add(node.id)
        descendants.append(node)
        queue.extend(sorted(children_map.get(node.id, []), key=lambda r: (r.created_at, r.id)))

    chain = [*ancestors, *descendants]
    return [
        {
            "id": r.id,
            "parentRoadmapId": r.parent_roadmap_id,
            "title": r.title,
            "source": r.source,
            "isActive": bool(r.is_active),
            "changeSummary": r.change_summary,
            "adaptationReason": r.adaptation_reason,
            "createdAt": r.created_at.isoformat(),
            "updatedAt": r.updated_at.isoformat(),
        }
        for r in chain
    ]


def get_active_roadmap(db: Session, user_id: int) -> Optional[CareerRoadmap]:
    return db.scalar(
        select(CareerRoadmap)
        .where(CareerRoadmap.user_id == user_id, CareerRoadmap.is_active.is_(True))
        .order_by(desc(CareerRoadmap.created_at))
    )


def sync_week_milestone_status(
    db: Session,
    *,
    user_id: int,
    week_number: int,
    status: str,
) -> None:
    """Sync weekly milestone status into the user's active roadmap's normalized row."""
    roadmap = get_active_roadmap(db, user_id)
    if not roadmap:
        return
    row = db.scalar(
        select(RoadmapMilestone).where(
            RoadmapMilestone.roadmap_id == roadmap.id,
            RoadmapMilestone.user_id == user_id,
            RoadmapMilestone.milestone_key == f"week:{week_number}",
        )
    )
    if not row:
        return
    now = _utc_now()
    row.status = status
    row.is_completed = status == "completed"
    row.completed_at = now if row.is_completed else None
    row.updated_at = now


def sync_completed_task_ids(
    db: Session,
    *,
    user_id: int,
    completed_ids: Iterable[str],
) -> None:
    """Sync task & project milestone completion checkboxes into active roadmap's rows."""
    roadmap = get_active_roadmap(db, user_id)
    if not roadmap:
        return
    done_set = {str(cid) for cid in completed_ids}
    rows = list(
        db.scalars(
            select(RoadmapMilestone).where(
                RoadmapMilestone.roadmap_id == roadmap.id,
                RoadmapMilestone.user_id == user_id,
                RoadmapMilestone.milestone_type.in_(("task", "project_milestone")),
            )
        ).all()
    )
    now = _utc_now()
    for row in rows:
        should_be_done = row.milestone_key in done_set
        if row.is_completed != should_be_done:
            row.is_completed = should_be_done
            row.status = "completed" if should_be_done else "not_started"
            row.completed_at = now if should_be_done else None
            row.updated_at = now


def extract_roadmap_state_from_milestones(
    milestones: List[RoadmapMilestone],
) -> tuple[List[str], Dict[str, str]]:
    """Derive legacy `completedIds` and `milestoneStatuses` dicts from normalized rows."""
    completed_ids: List[str] = []
    week_statuses: Dict[str, str] = {}
    for ms in milestones:
        if ms.milestone_type == "week" and ms.week_number is not None:
            week_statuses[str(ms.week_number)] = ms.status
        elif ms.is_completed:
            completed_ids.append(ms.milestone_key)
    return completed_ids, week_statuses


def compute_roadmap_stats(milestones: List[RoadmapMilestone]) -> Dict[str, int]:
    total_weeks = 0
    completed_weeks = 0
    total_tasks = 0
    completed_tasks = 0
    for ms in milestones:
        if ms.milestone_type == "week":
            total_weeks += 1
            if ms.is_completed or ms.status == "completed":
                completed_weeks += 1
        else:
            total_tasks += 1
            if ms.is_completed:
                completed_tasks += 1
    pct = clamp_pct((completed_tasks / total_tasks) * 100) if total_tasks > 0 else 0
    return {
        "totalWeeks": total_weeks,
        "completedWeeks": completed_weeks,
        "totalTasks": total_tasks,
        "completedTasks": completed_tasks,
        "completionPct": pct,
    }


def sync_career_analyses_cache(
    db: Session,
    *,
    user_id: int,
    roadmap: CareerRoadmap,
    milestones: List[RoadmapMilestone],
) -> None:
    """Keep legacy `career_analyses` active workspace row aligned with a selected roadmap."""
    completed_ids, week_statuses = extract_roadmap_state_from_milestones(milestones)
    analysis_row = db.scalar(select(CareerAnalysis).where(CareerAnalysis.user_id == user_id))
    now = datetime.utcnow()
    if not analysis_row:
        analysis_row = CareerAnalysis(
            user_id=user_id,
            analysis_json=json_dumps(roadmap.analysis),
            completed_ids_json=json_dumps(completed_ids),
            milestone_statuses_json=json_dumps(week_statuses),
            last_update_banner_json=None,
        )
        db.add(analysis_row)
    else:
        analysis_row.analysis_json = json_dumps(roadmap.analysis)
        analysis_row.completed_ids_json = json_dumps(completed_ids)
        analysis_row.milestone_statuses_json = json_dumps(week_statuses)
        analysis_row.last_update_banner_json = None
        analysis_row.updated_at = now
    db.flush()


def map_milestone(row: RoadmapMilestone) -> Dict[str, Any]:
    return {
        "id": row.id,
        "roadmapId": row.roadmap_id,
        "weekNumber": row.week_number,
        "milestoneKey": row.milestone_key,
        "milestoneType": row.milestone_type,
        "title": row.title,
        "detail": row.detail,
        "category": row.category,
        "estimatedHours": row.estimated_hours,
        "status": row.status,
        "isCompleted": bool(row.is_completed),
        "completedAt": row.completed_at.isoformat() if row.completed_at else None,
        "updatedAt": row.updated_at.isoformat(),
    }


def map_roadmap_summary(roadmap: CareerRoadmap, milestones: List[RoadmapMilestone]) -> Dict[str, Any]:
    stats = compute_roadmap_stats(milestones)
    return {
        "id": roadmap.id,
        "assessmentId": roadmap.assessment_id,
        "parentRoadmapId": roadmap.parent_roadmap_id,
        "title": roadmap.title,
        "targetRoles": list(roadmap.target_roles or []),
        "source": roadmap.source,
        "changeSummary": roadmap.change_summary,
        "adaptationReason": roadmap.adaptation_reason,
        "isActive": bool(roadmap.is_active),
        **stats,
        "createdAt": roadmap.created_at.isoformat(),
        "updatedAt": roadmap.updated_at.isoformat(),
    }
