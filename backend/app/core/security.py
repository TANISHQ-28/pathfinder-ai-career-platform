"""Password hashing, session token hashing, Supabase JWT, and Firebase ID token verification.

Primary auth (Supabase Auth):
- Asymmetric JWTs (ES256 / RS256 / EdDSA) verified against {SUPABASE_URL}/auth/v1/.well-known/jwks.json
  using PyJWKClient (10-minute cache TTL matching Supabase edge cache), checking iss, aud, exp, sub, role.
- Legacy HS256 JWT fallback: verified directly against {SUPABASE_URL}/auth/v1/user (never shares secret).

Legacy compatibility (preserved during gradual transition):
- Passwords use scrypt:<salt_hex>:<derived_64_byte_hex> (Node crypto.scryptSync defaults: N=16384, r=8, p=1)
- Opaque session tokens use 32 random bytes encoded as base64url (SHA-256 hex digest in `sessions`)
- Optional Firebase Admin SDK verification for existing Google Sign-In tokens
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import uuid
from typing import Any, Dict, Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_KEYLEN = 64
SALT_BYTES = 16
SESSION_TTL_DAYS = 7

_firebase_initialized = False
_jwk_client: Any = None
_jwk_client_url: str = ""


def _get_supabase_jwk_client(jwks_url: str, lifespan_seconds: int):
    """Return a cached PyJWKClient bound to the configured Supabase JWKS URL."""
    global _jwk_client, _jwk_client_url
    import jwt

    if _jwk_client is None or _jwk_client_url != jwks_url:
        _jwk_client = jwt.PyJWKClient(
            jwks_url,
            cache_jwk_set=True,
            lifespan=max(60, min(lifespan_seconds, 600)),
            timeout=5,
        )
        _jwk_client_url = jwks_url
    return _jwk_client


def _is_valid_uuid(value: str) -> bool:
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError):
        return False


def _verify_supabase_token_via_auth_api(token: str) -> Optional[Dict[str, Any]]:
    """Fallback verifier for HS256 projects: validate token directly with Supabase Auth server."""
    settings = get_settings()
    base = settings.supabase_url.strip().rstrip("/")
    apikey = settings.supabase_publishable_key.strip()
    if not base or not apikey:
        return None
    try:
        resp = httpx.get(
            f"{base}/auth/v1/user",
            headers={
                "apikey": apikey,
                "Authorization": f"Bearer {token}",
            },
            timeout=5.0,
        )
        if resp.status_code != 200:
            return None
        user_data = resp.json()
        sub = str(user_data.get("id") or "")
        email = str(user_data.get("email") or "").strip().lower()
        if not _is_valid_uuid(sub) or not email:
            return None
        if user_data.get("is_anonymous") is True:
            return None
        app_meta = user_data.get("app_metadata") or {}
        user_meta = user_data.get("user_metadata") or {}
        return {
            "sub": sub,
            "email": email,
            "role": "authenticated",
            "app_metadata": app_meta if isinstance(app_meta, dict) else {},
            "user_metadata": user_meta if isinstance(user_meta, dict) else {},
            "email_confirmed": bool(user_data.get("email_confirmed_at")),
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("Supabase Auth API token verification failed: %s", exc)
        return None


def verify_supabase_jwt(token: str) -> Optional[Dict[str, Any]]:
    """Verify a Supabase Auth access token JWT and return validated claims or None.

    Security guarantees:
    - Rejects expired, wrong-issuer, wrong-audience, and non-`authenticated` tokens (e.g., anon).
    - Rejects anonymous Supabase users (`is_anonymous=true`).
    - Rejects tokens without a valid UUID `sub` or non-empty `email`.
    - Never uses `user_metadata` for authorization decisions.
    """
    settings = get_settings()
    issuer = settings.supabase_issuer
    jwks_url = settings.supabase_jwks_url
    if not issuer or not jwks_url:
        return None
    if token.count(".") != 2:
        return None

    try:
        import jwt

        header = jwt.get_unverified_header(token)
        alg = str(header.get("alg") or "")
        if alg == "HS256":
            return _verify_supabase_token_via_auth_api(token)
        if alg not in ("ES256", "RS256", "EdDSA"):
            return None

        jwk_client = _get_supabase_jwk_client(jwks_url, settings.supabase_jwks_ttl_seconds)
        signing_key = jwk_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256", "EdDSA"],
            audience=settings.supabase_jwt_audience,
            issuer=issuer,
            options={"require": ["exp", "sub", "iss", "aud"]},
        )
    except Exception as exc:  # noqa: BLE001
        logger.debug("Supabase JWT verification rejected token: %s", exc)
        return None

    if claims.get("role") != "authenticated":
        return None
    if claims.get("is_anonymous") is True:
        return None
    sub = str(claims.get("sub") or "")
    email = str(claims.get("email") or "").strip().lower()
    if not _is_valid_uuid(sub) or not email:
        return None
    return claims


def hash_password(password: str) -> str:
    """Hash a password using the exact scrypt format stored by the existing app."""
    salt = secrets.token_hex(SALT_BYTES)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_KEYLEN,
    ).hex()
    return f"scrypt:{salt}:{derived}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against a stored scrypt:<salt>:<hash_hex> string in constant time."""
    if not stored_hash or not isinstance(stored_hash, str):
        return False
    parts = stored_hash.split(":")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt, expected_hex = parts
    if not salt or not expected_hex:
        return False
    try:
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            dklen=SCRYPT_KEYLEN,
        )
        expected = bytes.fromhex(expected_hex)
        if len(derived) != len(expected):
            return False
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def generate_session_token() -> str:
    """Generate a 32-byte URL-safe opaque Bearer token matching Node's base64url output."""
    raw = secrets.token_bytes(32)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def hash_session_token(raw_token: str) -> str:
    """Return SHA-256 hex digest matching the existing `sessions.token_hash` column."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _init_firebase_admin() -> bool:
    """Lazily initialize Firebase Admin SDK only when Google Sign-In verification is invoked."""
    global _firebase_initialized
    if _firebase_initialized:
        return True

    settings = get_settings()
    try:
        import firebase_admin
        from firebase_admin import credentials

        if firebase_admin._apps:
            _firebase_initialized = True
            return True

        cred = None
        if settings.firebase_service_account_json.strip():
            data = json.loads(settings.firebase_service_account_json)
            cred = credentials.Certificate(data)
        elif settings.firebase_credentials_path.strip() and os.path.exists(
            settings.firebase_credentials_path.strip()
        ):
            cred = credentials.Certificate(settings.firebase_credentials_path.strip())

        options: Dict[str, Any] = {}
        if settings.firebase_project_id.strip():
            options["projectId"] = settings.firebase_project_id.strip()

        if cred is not None:
            firebase_admin.initialize_app(cred, options or None)
        elif options:
            firebase_admin.initialize_app(options=options)
        else:
            firebase_admin.initialize_app()

        _firebase_initialized = True
        return True
    except Exception as exc:
        logger.warning("Firebase Admin SDK not initialized for Google token verification: %s", exc)
        return False


def verify_firebase_id_token(token: str) -> Optional[Dict[str, Any]]:
    """Verify an existing Firebase ID token and return decoded claims or None."""
    if not _init_firebase_admin():
        return None
    try:
        from firebase_admin import auth as fb_auth

        decoded = fb_auth.verify_id_token(token)
        if not isinstance(decoded, dict) or not decoded.get("uid"):
            return None
        return decoded
    except Exception:
        return None
