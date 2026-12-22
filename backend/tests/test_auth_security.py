"""Authentication parity, session token hashing, and signup/login/logout tests."""

from __future__ import annotations

from app.core.security import (
    generate_session_token,
    hash_password,
    hash_session_token,
    verify_password,
)


def test_scrypt_password_round_trip():
    stored = hash_password("StrongPass123!")
    assert stored.startswith("scrypt:")
    assert verify_password("StrongPass123!", stored) is True
    assert verify_password("WrongPass!", stored) is False
    assert verify_password("StrongPass123!", "invalid-format") is False


def test_session_token_hashing_is_deterministic_sha256():
    token = generate_session_token()
    assert len(token) >= 40
    h1 = hash_session_token(token)
    h2 = hash_session_token(token)
    assert h1 == h2
    assert len(h1) == 64


def test_signup_login_me_and_logout_flow(client):
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "fullName": "Alex Rivera",
            "email": "alex@example.com",
            "password": "SafePassword99!",
        },
    )
    assert signup_res.status_code == 201
    data = signup_res.json()
    token = data["token"]
    assert data["user"]["email"] == "alex@example.com"

    # Duplicate email returns 409
    dup_res = client.post(
        "/api/auth/signup",
        json={
            "fullName": "Alex Rivera",
            "email": "alex@example.com",
            "password": "SafePassword99!",
        },
    )
    assert dup_res.status_code == 409

    # /me accepts Bearer token
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["user"]["fullName"] == "Alex Rivera"

    # Logout invalidates session token
    logout_res = client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout_res.status_code == 200

    after_logout = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert after_logout.status_code == 401
