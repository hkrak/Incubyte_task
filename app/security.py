"""Argon2 password hashing and HS256 JWT token utilities."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from pwdlib import PasswordHash

from app.config import get_settings

password_hasher = PasswordHash.recommended()
# Dummy hash verified on unknown emails to equalize failed-login response timing.
DUMMY_PASSWORD_HASH = password_hasher.hash("constant-time-dummy-password")
TOKEN_ISSUER = "event-ticket-booking"


def create_access_token(user_id: UUID) -> str:
    """Create a signed HS256 JWT expiring after `access_token_minutes`."""
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "iss": TOKEN_ISSUER,
        "aud": TOKEN_ISSUER,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> UUID:
    """Validate signature, algorithm, issuer, audience, and expiry, returning user UUID."""
    payload = jwt.decode(
        token,
        get_settings().jwt_secret,
        algorithms=["HS256"],
        issuer=TOKEN_ISSUER,
        audience=TOKEN_ISSUER,
        options={"require": ["sub", "exp", "iss", "aud"]},
    )
    return UUID(payload["sub"])
