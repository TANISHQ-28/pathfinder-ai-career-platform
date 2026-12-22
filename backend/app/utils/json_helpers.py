"""Safe JSON parsing, skill-key normalization, and clamping helpers."""

from __future__ import annotations

import json
import math
import re
from typing import Any, TypeVar

T = TypeVar("T")


def safe_json_loads(raw: str | None, fallback: T) -> T:
    """Safely parse a JSON text column, returning fallback on missing or malformed values."""
    if not raw:
        return fallback
    try:
        parsed = json.loads(raw)
        return parsed  # type: ignore[return-value]
    except Exception:
        return fallback


def json_dumps(value: Any) -> str:
    """Compact deterministic JSON serializer for text JSON columns."""
    return json.dumps(value, ensure_ascii=False)


def normalize_skill_key(name: str) -> str:
    """Mirror Node's normalizeSkillKey() for exact unique-index compatibility."""
    cleaned = re.sub(r"[^a-z0-9+#]+", "-", (name or "").strip().lower())
    return cleaned.strip("-")


def clamp_pct(value: float | int | None) -> int:
    """Clamp numeric score into integer range [0, 100]."""
    if value is None:
        return 0
    try:
        num = float(value)
    except (TypeError, ValueError):
        return 0
    if not math.isfinite(num):
        return 0
    return max(0, min(100, round(num)))
