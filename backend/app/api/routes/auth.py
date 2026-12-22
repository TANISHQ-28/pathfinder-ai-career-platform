"""Authentication routes preserving exact existing account identity & session token format."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import require_auth, to_safe_user
from app.core.config import get_settings
from app.core.security import (
    SESSION_TTL_DAYS,
    generate_session_token,
    hash_password,
    hash_session_token,
    verify_password,
)
from app.db.database import get_db
from app.models.entities import SessionToken, User
from app.schemas.auth import AuthMeResponse, AuthResponse, LoginRequest, SignupRequest
from app.schemas.common import OkResponse

router = APIRouter(prefix="/auth", tags=["auth"])

EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _create_session(db: Session, user_id: int) -> str:
    raw_token = generate_session_token()
    db.add(
        SessionToken(
            user_id=user_id,
            token_hash=hash_session_token(raw_token),
            expires_at=datetime.utcnow() + timedelta(days=SESSION_TTL_DAYS),
        )
    )
    db.commit()
    return raw_token


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(body: SignupRequest, db: Session = Depends(get_db)):
    if not get_settings().allow_legacy_session_auth:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Legacy email/password signup is disabled. Use Supabase Auth.",
        )
    clean_name = body.fullName.strip()
    clean_email = body.email.strip().lower()
    if len(clean_name) < 2:
        raise HTTPException(
            status_code=400, detail="Please enter your full name (2–80 characters)."
        )
    if not EMAIL_PATTERN.match(clean_email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    existing = db.scalar(select(User.id).where(User.email == clean_email))
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Please log in instead.",
        )

    user = User(
        uid=f"local:{uuid.uuid4()}",
        email=clean_email,
        full_name=clean_name,
        auth_provider="email",
        password_hash=hash_password(body.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = _create_session(db, user.id)
    return AuthResponse(user=to_safe_user(user), token=token)


@router.post("/login", response_model=AuthResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
    if not get_settings().allow_legacy_session_auth:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Legacy email/password login is disabled. Use Supabase Auth.",
        )
    clean_email = body.email.strip().lower()
    if not EMAIL_PATTERN.match(clean_email) or not body.password:
        raise HTTPException(status_code=400, detail="Please enter both your email and password.")

    user = db.scalar(select(User).where(User.email == clean_email))
    if not user or not user.password_hash:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password. If you signed up with Google, use Google Sign-In.",
        )
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token = _create_session(db, user.id)
    return AuthResponse(user=to_safe_user(user), token=token)


@router.post("/logout", response_model=OkResponse)
def logout(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    if authorization and authorization.startswith("Bearer "):
        token = authorization[len("Bearer ") :].strip()
        if token:
            db.execute(
                delete(SessionToken).where(SessionToken.token_hash == hash_session_token(token))
            )
            db.commit()
    return OkResponse(ok=True)


@router.get("/me", response_model=AuthMeResponse)
def me(current_user: User = Depends(require_auth)):
    return AuthMeResponse(user=to_safe_user(current_user))
