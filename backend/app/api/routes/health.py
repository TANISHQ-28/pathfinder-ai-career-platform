"""Health check endpoint for Render probes and database connectivity verification."""

from __future__ import annotations

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.db.database import ping_database

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check():
    settings = get_settings()
    db_ok = False
    db_error = None
    try:
        db_ok = ping_database()
    except Exception as exc:  # noqa: BLE001
        db_error = str(exc)

    payload = {
        "status": "ok" if db_ok else "degraded",
        "service": "pathfinder-ai-fastapi",
        "database": "connected" if db_ok else "unavailable",
        "model": settings.gemini_model,
    }
    if db_error and settings.environment != "production":
        payload["detail"] = db_error
    return JSONResponse(
        status_code=status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
        content=payload,
    )
