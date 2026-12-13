"""Email and mobile OTP generation, hashing, rate-limited verification, and token validation."""

import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import TypeAdapter, ValidationError
from pydantic.networks import EmailStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import OtpVerification, User
from app.schemas import OtpSendOutput, OtpVerifyOutput

OTP_TTL_SECONDS = 300
MAX_OTP_ATTEMPTS = 5
_EMAIL_ADAPTER = TypeAdapter(EmailStr)
_PHONE_CLEAN_RE = re.compile(r"[\s\-()]+")
_PHONE_E164_RE = re.compile(r"^\+[1-9]\d{9,14}$")


def normalize_phone_number(raw: str) -> str:
    """Normalize 10-digit local or E.164 mobile numbers to +<country><digits>."""
    cleaned = _PHONE_CLEAN_RE.sub("", raw.strip())
    if re.fullmatch(r"\d{10}", cleaned):
        cleaned = f"+91{cleaned}"
    elif re.fullmatch(r"\d{11,15}", cleaned):
        cleaned = f"+{cleaned}"
    if not _PHONE_E164_RE.fullmatch(cleaned):
        raise HTTPException(
            status_code=422,
            detail="Enter a valid 10-digit mobile number or international number with country code",
        )
    return cleaned


def normalize_otp_target(channel: Literal["email", "phone"], target: str) -> str:
    """Validate and canonicalize email or phone OTP destination."""
    if channel == "email":
        try:
            return str(_EMAIL_ADAPTER.validate_python(target.strip())).lower()
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail="Enter a valid email address") from exc
    return normalize_phone_number(target)


def _hash_otp_code(channel: str, target: str, code: str) -> str:
    secret = get_settings().jwt_secret.encode()
    msg = f"{channel}:{target}:{code}".encode()
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def send_otp(db: Session, channel: Literal["email", "phone"], target: str) -> OtpSendOutput:
    """Create and store a hashed 6-digit OTP for email or mobile verification."""
    normalized = normalize_otp_target(channel, target)

    if channel == "email":
        if db.scalar(select(User.id).where(User.email == normalized)) is not None:
            raise HTTPException(status_code=409, detail="This email is already registered")
    elif db.scalar(select(User.id).where(User.phone_number == normalized)) is not None:
        raise HTTPException(status_code=409, detail="This mobile number is already registered")

    now = datetime.now(UTC)
    previous = list(
        db.scalars(
            select(OtpVerification).where(
                OtpVerification.channel == channel,
                OtpVerification.target == normalized,
                OtpVerification.verified.is_(False),
                OtpVerification.expires_at > now,
            )
        )
    )
    for row in previous:
        row.expires_at = now

    code = f"{secrets.randbelow(900000) + 100000}"
    record = OtpVerification(
        channel=channel,
        target=normalized,
        code_hash=_hash_otp_code(channel, normalized, code),
        expires_at=now + timedelta(seconds=OTP_TTL_SECONDS),
    )
    db.add(record)
    db.commit()

    return OtpSendOutput(
        channel=channel,
        target=normalized,
        expires_in_seconds=OTP_TTL_SECONDS,
        sandbox_otp=code,
    )


def verify_otp(
    db: Session, channel: Literal["email", "phone"], target: str, code: str
) -> OtpVerifyOutput:
    """Verify a 6-digit OTP code and issue a single-use registration verification token."""
    normalized = normalize_otp_target(channel, target)
    now = datetime.now(UTC)

    record = db.scalar(
        select(OtpVerification)
        .where(
            OtpVerification.channel == channel,
            OtpVerification.target == normalized,
            OtpVerification.verified.is_(False),
        )
        .order_by(OtpVerification.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    if record is None:
        raise HTTPException(status_code=400, detail="No active OTP found. Request a new code.")
    if record.expires_at <= now:
        raise HTTPException(status_code=400, detail="OTP expired. Please request a new code.")
    if record.attempts >= MAX_OTP_ATTEMPTS:
        raise HTTPException(
            status_code=429, detail="Too many failed OTP attempts. Request a new code."
        )

    expected_hash = _hash_otp_code(channel, normalized, code.strip())
    if not hmac.compare_digest(record.code_hash, expected_hash):
        record.attempts += 1
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid OTP code")

    token = uuid4().hex
    record.verified = True
    record.verification_token = token
    # Allow up to 15 minutes from verification to finish completing registration.
    record.expires_at = now + timedelta(minutes=15)
    db.commit()

    return OtpVerifyOutput(
        verified=True,
        channel=channel,
        target=normalized,
        verification_token=token,
    )


def consume_verification_token(
    db: Session, channel: Literal["email", "phone"], target: str, token: str
) -> None:
    """Validate and consume a verified OTP token during user registration."""
    now = datetime.now(UTC)
    record = db.scalar(
        select(OtpVerification)
        .where(
            OtpVerification.channel == channel,
            OtpVerification.target == target,
            OtpVerification.verification_token == token,
            OtpVerification.verified.is_(True),
        )
        .with_for_update()
    )
    if record is None or record.expires_at <= now:
        detail = (
            "Invalid or expired email OTP verification"
            if channel == "email"
            else "Invalid or expired mobile OTP verification"
        )
        raise HTTPException(status_code=400, detail=detail)

    record.expires_at = now
    db.flush()
