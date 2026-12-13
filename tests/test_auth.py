"""TDD specifications for user registration, login, and JWT authentication."""

from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy import select

from app.config import get_settings
from app.models import User


def test_register_hashes_password_and_normalizes_email(client, db):
    res = client.post(
        "/api/auth/register",
        json={
            "name": "  Asha Rao  ",
            "email": "  ASHA@Example.COM ",
            "password": "strong-password-123",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["name"] == "Asha Rao"
    assert body["email"] == "asha@example.com"
    assert body["is_admin"] is False
    assert "password" not in body and "password_hash" not in body

    user = db.scalar(select(User).where(User.email == "asha@example.com"))
    assert user is not None
    assert user.password_hash != "strong-password-123"


def test_register_rejects_public_admin_role_injection(client):
    res = client.post(
        "/api/auth/register",
        json={
            "name": "Attacker",
            "email": "attacker@example.com",
            "password": "strong-password-123",
            "is_admin": True,
        },
    )
    assert res.status_code == 422


def test_register_rejects_duplicate_email_case_insensitively(client):
    payload = {"name": "One", "email": "dup@example.com", "password": "strong-password-123"}
    assert client.post("/api/auth/register", json=payload).status_code == 201
    dup = client.post(
        "/api/auth/register",
        json={"name": "Two", "email": "DUP@example.com", "password": "another-password-123"},
    )
    assert dup.status_code == 409


def test_register_rejects_short_password_and_invalid_email(client):
    short_pw = client.post(
        "/api/auth/register",
        json={"name": "User", "email": "u@example.com", "password": "short"},
    )
    bad_email = client.post(
        "/api/auth/register",
        json={"name": "User", "email": "not-an-email", "password": "strong-password-123"},
    )
    assert short_pw.status_code == 422
    assert bad_email.status_code == 422


def test_login_issues_bearer_jwt_and_me_returns_profile(client):
    client.post(
        "/api/auth/register",
        json={"name": "Me", "email": "me@example.com", "password": "strong-password-123"},
    )
    login = client.post(
        "/api/auth/login",
        json={"email": "ME@example.com", "password": "strong-password-123"},
    )
    assert login.status_code == 200
    token_data = login.json()
    assert token_data["token_type"] == "bearer"

    me = client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {token_data['access_token']}"}
    )
    assert me.status_code == 200
    assert me.json()["email"] == "me@example.com"


def test_login_rejects_wrong_password_or_unknown_email(client):
    client.post(
        "/api/auth/register",
        json={"name": "Real", "email": "real@example.com", "password": "strong-password-123"},
    )
    bad_pw = client.post(
        "/api/auth/login",
        json={"email": "real@example.com", "password": "wrong-password"},
    )
    unknown = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "strong-password-123"},
    )
    assert bad_pw.status_code == 401
    assert unknown.status_code == 401


def test_protected_endpoint_rejects_missing_malformed_and_expired_tokens(client):
    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.get("/api/auth/me", headers={"Authorization": "Bearer bad.token"}).status_code == 401
    )

    expired = jwt.encode(
        {
            "sub": "00000000-0000-0000-0000-000000000001",
            "exp": datetime.now(UTC) - timedelta(minutes=1),
            "iss": "event-ticket-booking",
            "aud": "event-ticket-booking",
        },
        get_settings().jwt_secret,
        algorithm="HS256",
    )
    assert (
        client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code
        == 401
    )


def test_otp_send_verify_and_register_sets_verified_flags(client):
    email_send = client.post(
        "/api/auth/otp/send",
        json={"channel": "email", "target": "OTP.User@Example.com"},
    )
    assert email_send.status_code == 200
    email_otp = email_send.json()["sandbox_otp"]
    assert len(email_otp) == 6

    phone_send = client.post(
        "/api/auth/otp/send",
        json={"channel": "phone", "target": "9876543210"},
    )
    assert phone_send.status_code == 200
    assert phone_send.json()["target"] == "+919876543210"
    phone_otp = phone_send.json()["sandbox_otp"]

    # Wrong OTP fails and rate-limits after 5 bad attempts.
    for _ in range(5):
        bad = client.post(
            "/api/auth/otp/verify",
            json={"channel": "email", "target": "otp.user@example.com", "code": "000000"},
        )
        assert bad.status_code == 400
    locked = client.post(
        "/api/auth/otp/verify",
        json={"channel": "email", "target": "otp.user@example.com", "code": email_otp},
    )
    assert locked.status_code == 429

    # Request fresh email OTP and verify both channels.
    email_otp_2 = client.post(
        "/api/auth/otp/send",
        json={"channel": "email", "target": "otp.user@example.com"},
    ).json()["sandbox_otp"]
    email_token = client.post(
        "/api/auth/otp/verify",
        json={"channel": "email", "target": "otp.user@example.com", "code": email_otp_2},
    ).json()["verification_token"]
    phone_token = client.post(
        "/api/auth/otp/verify",
        json={"channel": "phone", "target": "9876543210", "code": phone_otp},
    ).json()["verification_token"]

    # Submitting phone without verification token is rejected.
    unverified_phone = client.post(
        "/api/auth/register",
        json={
            "name": "OTP User",
            "email": "otp.user@example.com",
            "password": "strong-password-123",
            "phone_number": "9876543210",
        },
    )
    assert unverified_phone.status_code == 400

    res = client.post(
        "/api/auth/register",
        json={
            "name": "OTP User",
            "email": "otp.user@example.com",
            "password": "strong-password-123",
            "phone_number": "9876543210",
            "email_verification_token": email_token,
            "phone_verification_token": phone_token,
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["phone_number"] == "+919876543210"
    assert body["email_verified"] is True
    assert body["phone_verified"] is True

    # Duplicate phone OTP send is rejected.
    dup_phone = client.post(
        "/api/auth/otp/send",
        json={"channel": "phone", "target": "+919876543210"},
    )
    assert dup_phone.status_code == 409
