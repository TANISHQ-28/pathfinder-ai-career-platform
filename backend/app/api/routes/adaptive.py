"""Authenticated Adaptive Learning API routes (owner-scoped, deterministic-first)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import User
from app.schemas.adaptive import (
    AdaptiveRecommendationsResponse,
    ApplyAdaptationRequest,
    ApplyAdaptationResponse,
    DismissAdaptationResponse,
    EvaluateAdaptationResponse,
    RoadmapLineageResponse,
    SkillProgressionOverview,
)
from app.services.adaptive_service import (
    AdaptationConflictError,
    AdaptationNotFoundError,
    apply_adaptation,
    dismiss_adaptation,
    evaluate_and_propose_adaptation,
    list_adaptations,
    map_adaptation,
)
from app.services.progression_service import get_user_skill_progressions
from app.services.roadmap_history_service import get_roadmap_lineage

router = APIRouter(prefix="/adaptive", tags=["adaptive"])


@router.get("/skills", response_model=SkillProgressionOverview)
def get_adaptive_skills(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Return owner-scoped deterministic progression summaries for all user skills."""
    return get_user_skill_progressions(db, user_id=current_user.id)


@router.get("/recommendations", response_model=AdaptiveRecommendationsResponse)
def get_adaptive_recommendations(
    includeResolved: bool = Query(default=False),
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """List pending (and optionally resolved) roadmap adaptation recommendations."""
    return list_adaptations(
        db,
        user_id=current_user.id,
        include_resolved=includeResolved,
    )


@router.post("/evaluate", response_model=EvaluateAdaptationResponse)
def evaluate_adaptive_roadmap(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Deterministically evaluate current skill progression against the active roadmap."""
    record, created, reason = evaluate_and_propose_adaptation(db, user=current_user)
    return {
        "created": created,
        "recommendation": map_adaptation(record) if record else None,
        "reason": reason,
    }


@router.post(
    "/recommendations/{adaptation_id}/apply",
    response_model=ApplyAdaptationResponse,
)
def apply_adaptive_recommendation(
    adaptation_id: int,
    body: ApplyAdaptationRequest = ApplyAdaptationRequest(),
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Transactionally apply a pending user-approved roadmap adaptation."""
    try:
        return apply_adaptation(
            db,
            user=current_user,
            adaptation_id=adaptation_id,
            use_ai_polish=bool(body.useAiPolish),
        )
    except AdaptationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except AdaptationConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post(
    "/recommendations/{adaptation_id}/dismiss",
    response_model=DismissAdaptationResponse,
)
def dismiss_adaptive_recommendation(
    adaptation_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Dismiss a pending adaptation proposal with cooldown until new evidence arrives."""
    try:
        return dismiss_adaptation(
            db,
            user_id=current_user.id,
            adaptation_id=adaptation_id,
        )
    except AdaptationNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except AdaptationConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/roadmaps/{roadmap_id}/lineage", response_model=RoadmapLineageResponse)
def get_adaptive_roadmap_lineage(
    roadmap_id: int,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Return owner-scoped parent/child version lineage and adaptation diffs."""
    lineage = get_roadmap_lineage(db, roadmap_id=roadmap_id, user_id=current_user.id)
    if lineage is None:
        raise HTTPException(status_code=404, detail="Roadmap not found.")
    return {"roadmapId": roadmap_id, "lineage": lineage}
