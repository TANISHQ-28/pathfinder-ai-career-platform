"""Voice-enabled AI Career Mentor SSE streaming endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import require_auth
from app.db.database import get_db
from app.models.entities import User
from app.schemas.mentor import MentorChatRequest
from app.services.gemini_client import format_gemini_error
from app.services.mentor_service import stream_mentor_reply

router = APIRouter(prefix="/mentor", tags=["mentor"])


@router.post("/chat")
def mentor_chat(
    body: MentorChatRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    try:
        generator = stream_mentor_reply(
            db=db,
            user_id=current_user.id,
            messages=body.messages,
            profile=body.profile,
            analysis=body.analysis,
            completed_task_ids=body.completedTaskIds,
            persona=body.persona,
            voice_mode=body.voiceMode,
        )
        return StreamingResponse(
            generator,
            media_type="text/event-stream; charset=utf-8",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )
    except Exception as exc:  # noqa: BLE001
        code, message = format_gemini_error(exc)
        raise HTTPException(status_code=code, detail=message) from exc
