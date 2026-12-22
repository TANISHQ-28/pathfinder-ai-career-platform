"""Career Progress Analytics Dashboard API route."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import User
from app.schemas.progress import ProgressDashboardSummary
from app.services.progress_service import get_progress_dashboard

router = APIRouter(prefix="/progress", tags=["progress"])


@router.get("", response_model=ProgressDashboardSummary)
def get_progress(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    return get_progress_dashboard(db, current_user.id)
