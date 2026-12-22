"""FastAPI authentication dependency for Supabase Auth JWTs + legacy fallback."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    hash_session_token,
    verify_firebase_id_token,
    verify_supabase_jwt,
)
from app.db.database import get_db
from app.models.entities import CareerProfile, SessionToken, User
from app.schemas.auth import SafeUserSchema


def to_safe_user(user: User) -> SafeUserSchema:
    return SafeUserSchema(
        id=user.id,
        uid=user.uid,
        authUserId=str(user.auth_user_id) if user.auth_user_id else None,
        email=user.email,
        fullName=user.full_name,
        authProvider=user.auth_provider,
    )


def get_or_create_supabase_user(
    db: Session,
    *,
    auth_user_id: uuid.UUID,
    email: str,
    full_name: str,
    provider: str = "email",
) -> User:
    """Resolve a verified Supabase Auth user to `public.users`.

    Security note:
    - Looks up strictly by `auth_user_id` (immutable Supabase JWT `sub`).
    - Never blindly auto-links a pre-existing legacy account solely by matching email,
      preventing account takeover via unverified email registration.
    """
    normalized_email = email.strip().lower()
    display_name = full_name.strip() or normalized_email.split("@")[0] or "Student"
    safe_provider = (provider or "email").strip()[:40]

    existing = db.scalar(select(User).where(User.auth_user_id == auth_user_id))
    if existing is not None:
        changed = False
        if normalized_email and existing.email != normalized_email:
            email_owner = db.scalar(
                select(User.id).where(User.email == normalized_email, User.id != existing.id)
            )
            if email_owner is None:
                existing.email = normalized_email
                changed = True
        if not existing.full_name and display_name:
            existing.full_name = display_name
            changed = True
        if changed:
            existing.updated_at = datetime.utcnow()
            db.commit()
            db.refresh(existing)
        return existing

    # Prevent hijacking a pre-existing non-Supabase/different-UUID email row
    email_conflict = db.scalar(select(User).where(User.email == normalized_email))
    if email_conflict is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "An account with this email already exists from a different sign-in method. "
                "Please sign in using your original method or contact support to migrate your account."
            ),
        )

    created = User(
        uid=f"supabase:{auth_user_id}",
        auth_user_id=auth_user_id,
        email=normalized_email,
        full_name=display_name,
        auth_provider=safe_provider,
        password_hash=None,
    )
    db.add(created)
    db.flush()

    existing_profile = db.scalar(select(CareerProfile.id).where(CareerProfile.user_id == created.id))
    if existing_profile is None:
        db.add(CareerProfile(user_id=created.id))

    db.commit()
    db.refresh(created)
    return created


def get_user_by_session_token(db: Session, raw_token: str) -> Optional[User]:
    """Lookup an unexpired opaque session token using its SHA-256 digest in `sessions`."""
    token_hash = hash_session_token(raw_token)
    now = datetime.utcnow()
    stmt = (
        select(User)
        .join(SessionToken, SessionToken.user_id == User.id)
        .where(SessionToken.token_hash == token_hash, SessionToken.expires_at > now)
    )
    return db.scalar(stmt)


def get_or_create_google_user(db: Session, *, uid: str, email: str, full_name: str) -> User:
    """Legacy Firebase Google Sign-In user resolution (kept inactive unless Firebase is configured)."""
    normalized_email = email.strip().lower()
    display_name = full_name.strip() or normalized_email.split("@")[0] or "Student"
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing:
        if existing.auth_provider == "google" and existing.uid != uid:
            existing.uid = uid
        if not existing.full_name:
            existing.full_name = display_name
        existing.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(existing)
        return existing

    created = User(
        uid=uid,
        email=normalized_email,
        full_name=display_name,
        auth_provider="google",
        password_hash=None,
    )
    db.add(created)
    db.commit()
    db.refresh(created)
    return created


def require_auth(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    """Verify a Supabase Auth JWT (primary), with optional legacy session/Firebase fallback."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Please sign in first.",
        )

    token = authorization[len("Bearer ") :].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized: Missing credentials token.",
        )

    settings = get_settings()

    # 1. Primary: Supabase Auth JWT (asymmetric JWKS / Auth API fallback for HS256)
    if settings.supabase_url.strip() and token.count(".") == 2:
        claims = verify_supabase_jwt(token)
        if claims is not None:
            sub = str(claims["sub"])
            email = str(claims.get("email") or "").strip().lower()
            # Display name is sourced from user_metadata strictly for non-security profile display
            user_meta = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
            app_meta = claims.get("app_metadata") if isinstance(claims.get("app_metadata"), dict) else {}
            full_name = str(
                user_meta.get("full_name")
                or user_meta.get("name")
                or email.split("@")[0]
                or "Student"
            )
            provider = str(app_meta.get("provider") or "email")
            return get_or_create_supabase_user(
                db,
                auth_user_id=uuid.UUID(sub),
                email=email,
                full_name=full_name,
                provider=provider,
            )

    # 2. Legacy compatibility: opaque PostgreSQL session token (email/password accounts)
    if settings.allow_legacy_session_auth:
        session_user = get_user_by_session_token(db, token)
        if session_user is not None:
            return session_user

    # 3. Legacy compatibility: Firebase Google Sign-In ID token verification (only if configured)
    if settings.firebase_project_id.strip() or settings.firebase_service_account_json.strip():
        decoded = verify_firebase_id_token(token)
        if decoded is not None:
            email = str(decoded.get("email") or "").strip()
            if not email:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Unauthorized: Verified account has no email address.",
                )
            full_name = str(decoded.get("name") or email.split("@")[0] or "Student")
            return get_or_create_google_user(
                db, uid=str(decoded["uid"]), email=email, full_name=full_name
            )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unauthorized: Invalid or expired session. Please sign in again.",
    )
