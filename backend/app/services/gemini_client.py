"""Shared official `google-genai` Python SDK client with retry and Pydantic validation."""

from __future__ import annotations

import logging
import time
from typing import Callable, Type, TypeVar

from pydantic import BaseModel

from app.core.config import get_settings

logger = logging.getLogger(__name__)

T = TypeVar("T")
SchemaT = TypeVar("SchemaT", bound=BaseModel)


class GeminiConfigurationError(RuntimeError):
    """Raised when GEMINI_API_KEY is missing or unconfigured."""


def get_gemini_client():
    """Return a configured google-genai Client reading GEMINI_API_KEY from server env."""
    settings = get_settings()
    api_key = settings.gemini_api_key.strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise GeminiConfigurationError(
            "GEMINI_API_KEY is not configured in the backend environment."
        )
    from google import genai

    return genai.Client(api_key=api_key)


def get_model_name() -> str:
    """Return the configured Gemini model name (default: gemini-3.5-flash-lite)."""
    return get_settings().gemini_model.strip() or "gemini-3.5-flash-lite"


def with_retry(fn: Callable[[], T], max_retries: int = 2) -> T:
    """Retry transient Gemini API failures (429 / 500 / 503) with exponential backoff."""
    last_error: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            message = str(exc).upper()
            retryable = any(
                code in message for code in ("429", "500", "503", "RESOURCE_EXHAUSTED", "UNAVAILABLE")
            )
            if not retryable or attempt == max_retries:
                raise
            time.sleep(0.5 * (2**attempt))
    assert last_error is not None
    raise last_error


def generate_structured_json(
    *,
    contents: object,
    system_instruction: str,
    response_model: Type[SchemaT],
    client=None,
) -> SchemaT:
    """Call Gemini with JSON schema enforcement and validate the result through Pydantic."""
    from google.genai import types

    ai = client if client is not None else get_gemini_client()
    model_name = get_model_name()

    def _call():
        return ai.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=response_model,
            ),
        )

    response = with_retry(_call)
    raw_text = (getattr(response, "text", None) or "").strip()
    if not raw_text:
        raise ValueError("Gemini returned an empty structured response.")
    return response_model.model_validate_json(raw_text)


def format_gemini_error(exc: Exception) -> tuple[int, str]:
    """Translate Gemini SDK errors into clear HTTP status codes and user-friendly text."""
    if isinstance(exc, GeminiConfigurationError):
        return 500, str(exc)
    raw = str(exc)
    upper = raw.upper()
    if "API_KEY_INVALID" in upper or ("400" in upper and "API KEY" in upper):
        return 400, "Your Gemini API key appears invalid. Verify GEMINI_API_KEY in backend env."
    if "PERMISSION_DENIED" in upper or "403" in upper:
        return 403, "Permission denied by Gemini API. Check your API key permissions."
    if "RESOURCE_EXHAUSTED" in upper or "429" in upper:
        return 429, "Rate limit reached on Gemini API. Please wait a moment and try again."
    return 502, raw or "Unexpected AI service error."
