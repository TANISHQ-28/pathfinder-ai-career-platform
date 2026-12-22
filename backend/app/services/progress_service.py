"""Real PostgreSQL progress analytics aggregation and activity logging service."""

from __future__ import annotations

from sqlalchemy import asc, desc, select
from sqlalchemy.orm import Session

from app.models.entities import (
    ActivityLog,
    AssessmentAttempt,
    CareerAnalysis,
    CareerProfile,
    InterviewSession,
    ProgressRecord,
    RoadmapAdaptation,
    SkillEvidenceEvent,
    UserProject,
    UserSkill,
)
from app.schemas.progress import (
    ActivityLogItem,
    ProgressDashboardSummary,
    ProgressRecordPoint,
    SkillDistributionBucket,
)
from app.utils.json_helpers import clamp_pct, safe_json_loads


def log_activity(db: Session, user_id: int, action_type: str, title: str, detail: str = "") -> None:
    """Append a real activity event to activity_logs."""
    db.add(
        ActivityLog(
            user_id=user_id,
            action_type=action_type[:60],
            title=title[:140],
            detail=detail[:320],
        )
    )
    db.flush()


def compute_real_progress_metrics(db: Session, user_id: int) -> dict:
    """Compute progress metrics strictly from real PostgreSQL rows — zero mock values."""
    profile_row = db.scalar(select(CareerProfile).where(CareerProfile.user_id == user_id))
    analysis_row = db.scalar(select(CareerAnalysis).where(CareerAnalysis.user_id == user_id))
    skill_rows = list(db.scalars(select(UserSkill).where(UserSkill.user_id == user_id)).all())
    project_rows = list(db.scalars(select(UserProject).where(UserProject.user_id == user_id)).all())
    attempt_rows = list(
        db.scalars(
            select(AssessmentAttempt).where(
                AssessmentAttempt.user_id == user_id,
                AssessmentAttempt.status == "completed",
            )
        ).all()
    )
    interview_rows = list(
        db.scalars(
            select(InterviewSession).where(
                InterviewSession.user_id == user_id,
                InterviewSession.status == "completed",
            )
        ).all()
    )

    analysis = safe_json_loads(analysis_row.analysis_json if analysis_row else None, None)
    completed_ids = set(
        safe_json_loads(analysis_row.completed_ids_json if analysis_row else None, [])
    )
    milestone_statuses = safe_json_loads(
        analysis_row.milestone_statuses_json if analysis_row else None, {}
    )

    total_tasks = 0
    completed_tasks = 0
    total_milestones = 0
    completed_milestones = 0
    in_progress_milestones = 0

    if isinstance(analysis, dict) and isinstance(analysis.get("roadmap"), list):
        roadmap = analysis["roadmap"]
        total_milestones = len(roadmap)
        for week in roadmap:
            tasks = week.get("tasks") or []
            week_done = 0
            for t in tasks:
                total_tasks += 1
                if t.get("id") in completed_ids:
                    completed_tasks += 1
                    week_done += 1
            explicit = milestone_statuses.get(str(week.get("weekNumber")))
            if explicit == "completed" or (tasks and week_done == len(tasks)):
                completed_milestones += 1
            elif explicit == "in_progress" or week_done > 0:
                in_progress_milestones += 1

    roadmap_completion_pct = clamp_pct((completed_tasks / total_tasks) * 100) if total_tasks else 0

    projects_total = len(project_rows)
    projects_completed = sum(1 for p in project_rows if p.status == "completed")
    projects_in_progress = sum(1 for p in project_rows if p.status == "in_progress")

    assessment_avg = (
        clamp_pct(sum((a.score_pct or 0) for a in attempt_rows) / len(attempt_rows))
        if attempt_rows
        else None
    )
    interview_avg = (
        clamp_pct(sum((i.overall_score or 0) for i in interview_rows) / len(interview_rows))
        if interview_rows
        else None
    )

    # Separate supporting evidence metrics from verified assessment metrics (never changes readiness formula)
    evidence_rows = list(
        db.scalars(
            select(SkillEvidenceEvent).where(SkillEvidenceEvent.user_id == user_id)
        ).all()
    )
    supporting_weighted_avg: int | None = None
    if evidence_rows:
        total_w = sum(float(e.evidence_weight) for e in evidence_rows if e.evidence_weight > 0)
        if total_w > 0:
            supporting_weighted_avg = clamp_pct(
                sum(e.normalized_score * float(e.evidence_weight) for e in evidence_rows) / total_w
            )
    interview_competency_count = len(
        {e.skill_key for e in evidence_rows if e.source_type == "interview"}
    )
    from app.services.progression_service import get_user_skill_progressions

    prog_overview = get_user_skill_progressions(db, user_id=user_id)
    pending_adaptations_count = len(
        db.scalars(
            select(RoadmapAdaptation.id).where(
                RoadmapAdaptation.user_id == user_id,
                RoadmapAdaptation.status == "pending",
            )
        ).all()
    )

    skills_total = len(skill_rows)
    skills_verified = sum(1 for s in skill_rows if s.verified_score is not None)

    buckets = {
        "Foundational (0–39%)": 0,
        "Developing (40–69%)": 0,
        "Proficient (70–84%)": 0,
        "Strong (85–100%)": 0,
    }
    score_sum = 0.0
    for s in skill_rows:
        effective = s.verified_score if s.verified_score is not None else s.self_reported_level
        score_sum += effective
        if effective < 40:
            buckets["Foundational (0–39%)"] += 1
        elif effective < 70:
            buckets["Developing (40–69%)"] += 1
        elif effective < 85:
            buckets["Proficient (70–84%)"] += 1
        else:
            buckets["Strong (85–100%)"] += 1

    avg_skill = (score_sum / skills_total) if skills_total else 0.0
    has_signal = bool(profile_row or analysis or skills_total or attempt_rows)
    overall_readiness = None
    if has_signal:
        if skills_total:
            skill_factor = avg_skill
        elif isinstance(analysis, dict):
            skills_dict = analysis.get("skills") or {}
            ex_cnt = len(skills_dict.get("existing") or [])
            ms_cnt = len(skills_dict.get("missing") or [])
            skill_factor = clamp_pct((ex_cnt / max(1, ex_cnt + ms_cnt)) * 100)
        else:
            skill_factor = 0

        project_factor = (
            clamp_pct(((projects_completed + projects_in_progress * 0.45) / projects_total) * 100)
            if projects_total
            else 0
        )
        weekly_hours = profile_row.weekly_hours if profile_row else 10
        commitment_factor = clamp_pct((weekly_hours / 20) * 100)
        verify_factor = assessment_avg if assessment_avg is not None else skill_factor

        overall_readiness = clamp_pct(
            skill_factor * 0.35
            + verify_factor * 0.25
            + roadmap_completion_pct * 0.20
            + project_factor * 0.10
            + commitment_factor * 0.10
        )

    return {
        "overallReadinessScore": overall_readiness,
        "roadmapCompletionPct": roadmap_completion_pct,
        "completedMilestones": completed_milestones,
        "inProgressMilestones": in_progress_milestones,
        "totalMilestones": total_milestones,
        "completedTasks": completed_tasks,
        "totalTasks": total_tasks,
        "projectsCompleted": projects_completed,
        "projectsInProgress": projects_in_progress,
        "projectsTotal": projects_total,
        "assessmentAveragePct": assessment_avg,
        "assessmentAttemptsCount": len(attempt_rows),
        "skillsTotal": skills_total,
        "skillsVerifiedCount": skills_verified,
        "skillDistribution": [
            SkillDistributionBucket(label=k, count=v) for k, v in buckets.items()
        ],
        "interviewSessionsCount": len(interview_rows),
        "interviewAveragePct": interview_avg,
        "supportingEvidenceWeightedAvg": supporting_weighted_avg,
        "interviewCompetencyCount": interview_competency_count,
        "masteredSkillsCount": prog_overview.summary.mastered,
        "persistentWeaknessesCount": prog_overview.summary.persistentWeakness,
        "pendingAdaptationsCount": pending_adaptations_count,
    }


def record_progress_snapshot(db: Session, user_id: int) -> None:
    """Persist a historical progress snapshot when a user has real signal."""
    metrics = compute_real_progress_metrics(db, user_id)
    if metrics["overallReadinessScore"] is None:
        return
    db.add(
        ProgressRecord(
            user_id=user_id,
            readiness_score=metrics["overallReadinessScore"],
            roadmap_completion_pct=metrics["roadmapCompletionPct"],
            assessment_avg_pct=metrics["assessmentAveragePct"],
            projects_completed=metrics["projectsCompleted"],
            skills_verified=metrics["skillsVerifiedCount"],
        )
    )
    db.flush()


def get_progress_dashboard(db: Session, user_id: int) -> ProgressDashboardSummary:
    """Build complete analytics dashboard payload from PostgreSQL records."""
    metrics = compute_real_progress_metrics(db, user_id)
    history_rows = list(
        db.scalars(
            select(ProgressRecord)
            .where(ProgressRecord.user_id == user_id)
            .order_by(asc(ProgressRecord.recorded_at))
            .limit(24)
        ).all()
    )
    activity_rows = list(
        db.scalars(
            select(ActivityLog)
            .where(ActivityLog.user_id == user_id)
            .order_by(desc(ActivityLog.created_at))
            .limit(20)
        ).all()
    )

    return ProgressDashboardSummary(
        **metrics,
        history=[
            ProgressRecordPoint(
                id=h.id,
                readinessScore=h.readiness_score,
                roadmapCompletionPct=h.roadmap_completion_pct,
                assessmentAvgPct=h.assessment_avg_pct,
                projectsCompleted=h.projects_completed,
                skillsVerified=h.skills_verified,
                recordedAt=h.recorded_at.isoformat(),
            )
            for h in history_rows
        ],
        recentActivity=[
            ActivityLogItem(
                id=a.id,
                actionType=a.action_type,
                title=a.title,
                detail=a.detail,
                createdAt=a.created_at.isoformat(),
            )
            for a in activity_rows
        ],
    )
