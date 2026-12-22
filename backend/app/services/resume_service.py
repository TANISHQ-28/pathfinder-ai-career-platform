"""Resume/notes extraction service using google-genai multimodal inputs."""

from __future__ import annotations

import base64

from app.schemas.diagnosis import ResumeExtractionResult
from app.services.gemini_client import generate_structured_json

ALLOWED_UPLOAD_MIME_TYPES = {
    "application/pdf",
    "text/plain",
    "image/png",
    "image/jpeg",
    "image/webp",
}


def extract_resume_background(
    *,
    file_name: str,
    mime_type: str,
    base64_data: str | None = None,
    text_content: str | None = None,
    client=None,
) -> ResumeExtractionResult:
    """Extract education/status, summary, technical skills, and suggested roles from a file."""
    if mime_type not in ALLOWED_UPLOAD_MIME_TYPES:
        raise ValueError(
            "Unsupported file format. Please upload a PDF, TXT, PNG, JPG, or WEBP file."
        )

    instruction = (
        f"Read this student's uploaded resume or study notes ({file_name or 'document'}) and extract "
        "their current education/career status, a clear 3-4 sentence first-person summary of what "
        "they are currently doing and have built/studied, up to 10 concrete technical skills, and "
        "1-3 fitting tech career roles from: Software Engineer, Full-Stack Engineer, Frontend Engineer, "
        "Backend Engineer, AI / ML Engineer, Data Scientist, Cloud & DevOps Engineer, Mobile App Developer."
    )

    if mime_type == "text/plain":
        cleaned = (text_content or "").strip()[:20000]
        if not cleaned:
            raise ValueError("The uploaded text file appears to be empty.")
        contents: object = f"{instruction}\n\nDOCUMENT CONTENT:\n{cleaned}"
    else:
        if not base64_data:
            raise ValueError("Missing file data. Please try uploading again.")
        from google.genai import types

        raw_bytes = base64.b64decode(base64_data)
        contents = [
            types.Part.from_bytes(data=raw_bytes, mime_type=mime_type),
            instruction,
        ]

    return generate_structured_json(
        contents=contents,
        system_instruction=(
            "You extract structured career background from student resumes, transcripts, and notes "
            "quickly and accurately in plain English."
        ),
        response_model=ResumeExtractionResult,
        client=client,
    )
