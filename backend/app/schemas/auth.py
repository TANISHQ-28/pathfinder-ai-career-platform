"""Authentication request/response schemas (preserves exact existing API contract)."""

from __future__ import annotations

from pydantic import Field

from app.schemas.common import ApiModel


class SafeUserSchema(ApiModel):
    id: int
    uid: str
    authUserId: str | None = None
    email: str
    fullName: str
    authProvider: str


class SignupRequest(ApiModel):
    fullName: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(ApiModel):
    email: str = Field(..., min_length=3, max_length=160)
    password: str = Field(..., min_length=1, max_length=128)


class AuthResponse(ApiModel):
    user: SafeUserSchema
    token: str


class AuthMeResponse(ApiModel):
    user: SafeUserSchema
