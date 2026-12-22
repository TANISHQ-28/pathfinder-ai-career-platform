"""Gemini API helpers using the google-genai Python SDK.

Reads GEMINI_API_KEY strictly from environment variables.
"""

from __future__ import annotations

import json
import os
from io import BytesIO
from typing import Any

from google import genai
from google.genai import types

FAST_MODEL = "gemini-3.1-flash-lite"

PERSONA_PROMPTS = {
    "senior": (
        "You are a warm, encouraging Friendly Senior Mentor talking to a college student. "
        "Be practical, supportive, and concise with clear next steps."
    ),
    "strict": (
        "You are a blunt, disciplined Strict Teacher Mode mentor. No fluff, direct feedback, "
        "high standards, and concrete accountability tasks."
    ),
    "future": (
        "You are Future You (5 Years Ahead), speaking in first person ('Remember when we...'). "
        "Be calm, reflective, confident, and inspiring."
    ),
}

EXPLICIT_UPDATE_TERMS = (
    "update the roadmap",
    "update my roadmap",
    "apply this to my roadmap",
    "apply to my roadmap",
    "change my roadmap",
    "modify my roadmap",
    "save this plan to my roadmap",
)


def _get_client() -> genai.Client:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not set. Add it to your environment or .env file."
        )
    return genai.Client(api_key=api_key)


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[-1]
        cleaned = cleaned.rsplit("```", 1)[0].strip()
    return json.loads(cleaned)


def extract_resume_bytes(
    file_bytes: bytes, mime_type: str, filename: str
) -> dict[str, Any]:
    client = _get_client()
    extracted_text = ""

    if mime_type == "application/pdf":
        from pypdf import PdfReader

        reader = PdfReader(BytesIO(file_bytes))
        extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages)[:12000]
        contents: Any = (
            f"Extract candidate background from resume '{filename}'. "
            "Return STRICT JSON with keys: summary (string), skills (list of strings), "
            "education (string), projects (list of strings).\n\n"
            f"{extracted_text}"
        )
    elif mime_type.startswith("text/"):
        extracted_text = file_bytes.decode("utf-8", errors="replace")[:12000]
        contents = (
            f"Extract candidate background from notes/resume '{filename}'. "
            "Return STRICT JSON with keys: summary (string), skills (list of strings), "
            "education (string), projects (list of strings).\n\n"
            f"{extracted_text}"
        )
    else:
        contents = [
            types.Part.from_bytes(data=file_bytes, mime_type=mime_type),
            (
                "Extract candidate background from this resume/notes image. "
                "Return STRICT JSON with keys: summary (string), skills (list of strings), "
                "education (string), projects (list of strings)."
            ),
        ]

    resp = client.models.generate_content(
        model=FAST_MODEL,
        contents=contents,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    return _extract_json(resp.text or "{}")


def generate_career_analysis(profile: dict[str, Any]) -> dict[str, Any]:
    client = _get_client()
    prompt = f"""
You are PathFinder AI, an encouraging, practical career coach for college students.
Analyze this student profile and return STRICT JSON matching this exact structure:
{{
  "momentumAudit": {{
    "headline": "short upbeat headline",
    "summary": "2-3 concise student-friendly sentences",
    "strengths": ["...", "..."],
    "bottleneck": "main blocker in plain English"
  }},
  "studyApproach": {{
    "strategyName": "short catchy name",
    "principles": ["action step 1", "action step 2", "action step 3"],
    "weeklyRhythm": "simple weekly routine"
  }},
  "existingSkills": [{{"name": "Skill", "evidence": "short reason"}}],
  "missingSkills": [{{"name": "Skill", "priority": "high|medium", "why": "short reason"}}],
  "roadmap": [
    {{
      "week": 1,
      "theme": "Week theme",
      "focus": "1-sentence goal",
      "tasks": [{{"id": "w1-t1", "title": "concrete task", "estHours": 3}}]
    }}
  ],
  "projects": [
    {{
      "id": "p1",
      "title": "Practical portfolio project",
      "difficulty": "Beginner|Intermediate",
      "estWeeks": 2,
      "summary": "What they build and why recruiters care",
      "skillsUsed": ["Skill A", "Skill B"]
    }}
  ]
}}

Generate 4 weeks in `roadmap` (3-4 tasks per week) and 2 projects in `projects`.

Student Profile:
{json.dumps(profile, indent=2)}
"""
    resp = client.models.generate_content(
        model=FAST_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    return _extract_json(resp.text or "{}")


def customize_roadmap(
    profile: dict[str, Any], analysis: dict[str, Any], instruction: str
) -> dict[str, Any]:
    client = _get_client()
    prompt = f"""
Update ONLY the `roadmap` and `projects` arrays below based on the student's request.
Return STRICT JSON: {{"roadmap": [...], "projects": [...], "note": "1-sentence summary of what changed"}}.
Keep unique task ids like w1-t1, w1-t2.

Student request: {instruction}
Profile roles: {profile.get("target_roles", [])}
Current roadmap: {json.dumps(analysis.get("roadmap", []))}
Current projects: {json.dumps(analysis.get("projects", []))}
"""
    resp = client.models.generate_content(
        model=FAST_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    return _extract_json(resp.text or "{}")


def chat_with_mentor(
    persona: str,
    user_message: str,
    history: list[dict[str, Any]],
    profile: dict[str, Any] | None,
    analysis: dict[str, Any] | None,
) -> dict[str, Any]:
    client = _get_client()
    system = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["senior"])
    explicit_update = any(term in user_message.lower() for term in EXPLICIT_UPDATE_TERMS)

    recent_history = [
        {"role": m["role"], "content": m["content"]} for m in history[-8:]
    ]

    prompt = f"""
{system}

Rules:
- Reply naturally in plain student-friendly language.
- DO NOT overwrite the user's saved roadmap unless explicitUpdate is true.
- If the user asks about adjusting their study plan/roadmap (even casually), include a `suggestedRoadmapInstruction` string (short command) so the UI can show an optional "Apply to Roadmap" button. Otherwise set it to null.

Return STRICT JSON:
{{
  "reply": "your conversational reply",
  "applyRoadmapNow": {str(explicit_update).lower()},
  "suggestedRoadmapInstruction": "short instruction string or null"
}}

Context:
- Roles: {(profile or {}).get("target_roles", [])}
- Struggle: {(profile or {}).get("primary_struggle", "Unknown")}
- Weekly hours: {(profile or {}).get("weekly_hours", 10)}
- Current roadmap themes: {[w.get("theme") for w in (analysis or {}).get("roadmap", [])]}
- Recent history: {json.dumps(recent_history)}
- User message: {user_message}
"""
    resp = client.models.generate_content(
        model=FAST_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    data = _extract_json(resp.text or "{}")
    data["applyRoadmapNow"] = bool(explicit_update and analysis is not None)
    return data
