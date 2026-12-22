"""Voice-enabled AI Career Mentor persona system, explicit-command guard, and SSE streaming."""

from __future__ import annotations

import json
import re
from collections.abc import Generator
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import CareerAnalysis as CareerAnalysisModel, RoadmapMilestone, User
from app.schemas.mentor import MentorTurnInput
from app.schemas.workspace import DiagnosticProfile
from app.services.gemini_client import get_gemini_client, get_model_name, with_retry
from app.services.progress_service import log_activity
from app.services.roadmap_history_service import (
    create_roadmap_snapshot,
    enforce_locked_completed_milestones,
    get_active_roadmap,
    load_milestone_completion_locks,
    sync_career_analyses_cache,
)
from app.services.roadmap_service import build_student_context, regenerate_roadmap_and_projects
from app.utils.json_helpers import json_dumps, safe_json_loads

PERSONA_PROMPTS: Dict[str, str] = {
    "senior": (
        "PERSONA — FRIENDLY SENIOR MENTOR (STRICTLY ENFORCED):\n"
        "- Speak like a warm, encouraging older college senior or young software engineer grabbing coffee with a friend.\n"
        "- Use supportive phrasing: 'You've got this', 'Honestly, almost everyone gets stuck here at first'.\n"
        "- Keep explanations light, upbeat, clear, and zero-judgment. Avoid emojis and decorative markdown symbols."
    ),
    "strict": (
        "PERSONA — STRICT TEACHER MODE (STRICTLY ENFORCED):\n"
        "- Speak like a blunt, disciplined, no-nonsense CS professor who refuses to let the student coast.\n"
        "- Zero sugarcoating, zero empty compliments, zero fluff. Give direct, firm feedback.\n"
        "- Use short commanding sentences and end with a concrete drill, deadline, or concept check. Never use emojis."
    ),
    "future": (
        "PERSONA — FUTURE YOU (5 YEARS AHEAD) (STRICTLY ENFORCED):\n"
        "- Speak in first-person ('we', 'us', 'our') as the student's successful self 5 years in the future.\n"
        "- Reflective first-person continuity: 'Remember when we struggled with this back in college? Here is how we fixed it...'\n"
        "- Tone: calm, personal, confident, grounded, and inspiring. Never break character or use emojis."
    ),
}

_EXPLICIT_ROADMAP_PATTERNS = [
    re.compile(
        r"\b(update|change|modify|edit|rewrite|rebuild|replace|refresh|revise|sync)\s+(my|the|this)?\s*(learning\s+)?(roadmap|plan\s+on\s+my\s+roadmap)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(apply|save|push|add|put|move|commit)\s+(this|these|that|it|the\s+changes|those\s+changes|this\s+plan|that\s+plan|your\s+suggestions?|the\s+suggestions?)\s+(to|into|in|on)\s+(my|the)\s*(roadmap|plan)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(save|apply)\s+(this|that|the)\s+(modified\s+)?(plan|changes|roadmap)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bgo\s+ahead\s+(and\s+)?(update|change|apply|modify)\s+(my|the)?\s*(roadmap|plan)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\byes[,.!]?\s+(update|apply|save|change)\s+(it|this|my\s+roadmap|the\s+roadmap)\b",
        re.IGNORECASE,
    ),
]


def is_explicit_roadmap_update_command(text: str) -> bool:
    """Strict explicit-command guard: never overwrite Roadmap during normal conversation."""
    normalized = re.sub(r"\s+", " ", (text or "").strip().lower())
    if not normalized:
        return False
    return any(pattern.search(normalized) for pattern in _EXPLICIT_ROADMAP_PATTERNS)


def does_reply_suggest_plan_change(user_text: str, assistant_text: str) -> bool:
    """Detect when a conversational reply proposes a roadmap tweak so UI can show an optional Apply button."""
    combined = f"{user_text} {assistant_text}".lower()
    mentions_artifacts = bool(
        re.search(
            r"\b(week\s*\d|roadmap|portfolio project|project idea|replace|swap out|skip\s+\w+|instead of|beginner-friendly|more basic|lighter pace|shift focus|focus more on)\b",
            assistant_text,
            re.IGNORECASE,
        )
    )
    proposes_tweak = bool(
        re.search(
            r"\b(we could|you could|i suggest|i recommend|try swapping|swap|replace|skip|move\s+.+\s+to\s+week|adjust your|tweak your|modify your|add\s+.+\s+to\s+week|focus on\s+.+\s+projects?)\b",
            combined,
            re.IGNORECASE,
        )
    )
    return mentions_artifacts and proposes_tweak


def _sse(payload: Dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def stream_mentor_reply(
    *,
    db: Session,
    user_id: int,
    messages: List[MentorTurnInput],
    profile: Optional[DiagnosticProfile],
    analysis: Optional[Dict[str, Any]],
    completed_task_ids: List[str],
    persona: str,
    voice_mode: bool,
    client=None,
) -> Generator[str, None, None]:
    """Stream Server-Sent Events matching the React MentorSection contract verbatim."""
    from google.genai import types

    ai = client if client is not None else get_gemini_client()
    model_name = get_model_name()
    active_persona = persona if persona in ("strict", "future") else "senior"

    latest_user_message = ""
    for msg in reversed(messages):
        if msg.role == "user":
            latest_user_message = msg.content
            break

    explicit_update = bool(analysis) and is_explicit_roadmap_update_command(latest_user_message)
    context_block = build_student_context(profile, analysis, completed_task_ids)

    format_rule = (
        "VOICE MODE ACTIVE (CRITICAL):\n"
        "- Reply in 2 to 4 natural, conversational spoken sentences MAXIMUM.\n"
        "- Do NOT use bullet lists, emojis, markdown symbols (*, #, -, backticks), or code blocks."
        if voice_mode
        else "TEXT MODE:\n"
        "- Keep answers crisp, clear, student-friendly, and easy to read (short paragraphs or 3-4 clean points).\n"
        "- Never use emojis or decorative symbols. Stay 100% in your active persona voice."
    )

    if analysis and explicit_update:
        sync_rule = (
            "EXPLICIT ROADMAP UPDATE REQUESTED:\n"
            "- The student explicitly asked to update their Roadmap tab right now.\n"
            "- Confirm naturally in persona that you are applying these updates to their live Roadmap & Projects tab."
        )
    elif analysis:
        sync_rule = (
            "STRICT CONVERSATIONAL-ONLY RULE (DO NOT OVERWRITE ROADMAP):\n"
            "- The student did NOT explicitly command updating the Roadmap tab.\n"
            "- Give conversational advice or ideas ONLY. NEVER claim you already modified their Roadmap tab.\n"
            "- If proposing changes, remind them they can click 'Apply Suggested Changes to Roadmap' or say 'update the roadmap'."
        )
    else:
        sync_rule = ""

    system_instruction = (
        "You are PathFinder AI's Career Mentor.\n"
        f"{PERSONA_PROMPTS[active_persona]}\n\n"
        f"{context_block}\n\n"
        f"{sync_rule}\n\n"
        f"{format_rule}"
    )

    contents = [
        types.Content(
            role="model" if m.role == "assistant" else "user",
            parts=[types.Part.from_text(text=m.content)],
        )
        for m in messages[-14:]
    ]

    streamed_text = ""
    stream = with_retry(
        lambda: ai.models.generate_content_stream(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(system_instruction=system_instruction),
        )
    )

    for chunk in stream:
        text = getattr(chunk, "text", None)
        if text:
            streamed_text += text
            yield _sse({"text": text})

    if explicit_update and analysis is not None:
        yield _sse({"updatingRoadmap": True})
        recent_context = "\n".join(
            f"{'Mentor' if m.role == 'assistant' else 'Student'}: {m.content}"
            for m in messages[-4:]
        )
        updated = regenerate_roadmap_and_projects(
            profile=profile,
            analysis=analysis,
            completed_task_ids=completed_task_ids,
            adjustment_instructions=(
                f"Apply the student's explicit roadmap request based on this recent exchange:\n{recent_context}"
            ),
            client=ai,
        )
        valid_ids = {
            t.id for w in updated.roadmap for t in w.tasks
        } | {
            ms.id for p in updated.projects for ms in p.milestones
        }
        next_completed = [cid for cid in completed_task_ids if cid in valid_ids]

        next_analysis = {
            **analysis,
            "roadmap": [w.model_dump() for w in updated.roadmap],
            "projects": [p.model_dump() for p in updated.projects],
        }

        user = db.get(User, user_id)
        active_roadmap = get_active_roadmap(db, user_id)
        row = db.scalar(
            select(CareerAnalysisModel).where(CareerAnalysisModel.user_id == user_id)
        )
        new_roadmap_id: Optional[int] = None

        if user is not None:
            locked_keys: set[str] = set()
            locked_week_statuses: Dict[str, str] = {}
            original_completed_at: Dict[str, Any] = {}
            base_analysis_for_locks = analysis
            parent_id: Optional[int] = None
            target_roles: List[str] = (
                list(profile.targetRoles) if profile and profile.targetRoles else []
            )
            assessment_id: Optional[int] = None
            if active_roadmap is not None:
                parent_id = active_roadmap.id
                base_analysis_for_locks = (
                    active_roadmap.analysis if isinstance(active_roadmap.analysis, dict) else analysis
                )
                if not target_roles:
                    target_roles = list(active_roadmap.target_roles or [])
                assessment_id = active_roadmap.assessment_id
                locked_keys, locked_week_statuses, original_completed_at = (
                    load_milestone_completion_locks(
                        db, roadmap_id=active_roadmap.id, user_id=user_id
                    )
                )

            next_analysis, preserved_ids = enforce_locked_completed_milestones(
                base_analysis_for_locks,
                next_analysis,
                locked_keys,
            )
            valid_ids = {
                t["id"]
                for w in (next_analysis.get("roadmap") or [])
                for t in (w.get("tasks") or [])
                if isinstance(t, dict) and t.get("id")
            } | {
                ms["id"]
                for p in (next_analysis.get("projects") or [])
                for ms in (p.get("milestones") or [])
                if isinstance(ms, dict) and ms.get("id")
            }
            next_completed = sorted(
                ({cid for cid in completed_task_ids if cid in valid_ids} | set(preserved_ids))
            )

            existing_week_statuses = dict(
                safe_json_loads(row.milestone_statuses_json, {}) if row else {}
            )
            for wk, st in locked_week_statuses.items():
                if st == "completed" or wk not in existing_week_statuses:
                    existing_week_statuses[wk] = st

            snapshot = create_roadmap_snapshot(
                db,
                user=user,
                analysis_dict=next_analysis,
                source="mentor",
                title=active_roadmap.title if active_roadmap else None,
                target_roles=target_roles,
                assessment_id=assessment_id,
                parent_roadmap_id=parent_id,
                change_summary=updated.changeSummary,
                completed_ids=next_completed,
                milestone_statuses=existing_week_statuses,
                preserved_completed_at=original_completed_at,
            )
            new_roadmap_id = snapshot.id
            new_milestones = list(
                db.scalars(
                    select(RoadmapMilestone).where(
                        RoadmapMilestone.roadmap_id == snapshot.id,
                        RoadmapMilestone.user_id == user_id,
                    )
                ).all()
            )
            sync_career_analyses_cache(
                db,
                user_id=user_id,
                roadmap=snapshot,
                milestones=new_milestones,
            )
            row = db.scalar(
                select(CareerAnalysisModel).where(CareerAnalysisModel.user_id == user_id)
            )
            if row:
                row.last_update_banner_json = json_dumps(
                    {
                        "summary": updated.changeSummary,
                        "source": "mentor",
                        "unseen": True,
                    }
                )
            log_activity(db, user_id, "roadmap", "Mentor updated roadmap", updated.changeSummary)
            db.commit()
        elif row:
            row.analysis_json = json_dumps(next_analysis)
            row.completed_ids_json = json_dumps(next_completed)
            row.last_update_banner_json = json_dumps(
                {
                    "summary": updated.changeSummary,
                    "source": "mentor",
                    "unseen": True,
                }
            )
            db.commit()

        update_payload: Dict[str, Any] = {
            "changeSummary": updated.changeSummary,
            "roadmap": next_analysis["roadmap"],
            "projects": next_analysis["projects"],
        }
        if new_roadmap_id is not None:
            update_payload["roadmapId"] = new_roadmap_id

        yield _sse({"roadmapUpdate": update_payload})
    elif analysis is not None and does_reply_suggest_plan_change(latest_user_message, streamed_text):
        yield _sse(
            {
                "suggestedRoadmapChange": {
                    "summary": "Apply the roadmap adjustment discussed in this reply",
                    "instruction": f"Apply this student-mentor exchange to the roadmap: {latest_user_message}",
                }
            }
        )

    yield _sse({"done": True})
