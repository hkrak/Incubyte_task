"""Authentication endpoints: OTP verification, register, login, and profile."""

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.dependencies import CurrentUser, Database
from app.models import User
from app.schemas import (
    LoginInput,
    OtpSendInput,
    OtpSendOutput,
    OtpVerifyInput,
    OtpVerifyOutput,
    OwnerRegisterInput,
    RegisterInput,
    TokenOutput,
    UserOutput,
)
from app.security import DUMMY_PASSWORD_HASH, create_access_token, password_hasher
from app.services.otp import (
    consume_verification_token,
    normalize_phone_number,
    send_otp,
    verify_otp,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/otp/send", response_model=OtpSendOutput)
def send_registration_otp(data: OtpSendInput, db: Database) -> OtpSendOutput:
    """Send a 6-digit OTP to verify email or mobile number during registration."""
    return send_otp(db, data.channel, data.target)


@router.post("/otp/verify", response_model=OtpVerifyOutput)
def verify_registration_otp(data: OtpVerifyInput, db: Database) -> OtpVerifyOutput:
    """Verify an email or mobile OTP code and return a verification token."""
    return verify_otp(db, data.channel, data.target, data.code)


def _create_user_account(
    data: RegisterInput,
    db: Database,
    *,
    is_owner: bool = False,
    organization_name: str | None = None,
) -> User:
    """Create an attendee or event-owner account after validating OTP tokens."""
    email_verified = False
    if data.email_verification_token is not None:
        consume_verification_token(db, "email", data.email, data.email_verification_token)
        email_verified = True

    normalized_phone: str | None = None
    phone_verified = False
    if data.phone_number is not None:
        normalized_phone = normalize_phone_number(data.phone_number)
        if not data.phone_verification_token:
            raise HTTPException(status_code=400, detail="Mobile number must be verified via OTP")
        consume_verification_token(db, "phone", normalized_phone, data.phone_verification_token)
        phone_verified = True

    user = User(
        name=data.name,
        email=data.email,
        phone_number=normalized_phone,
        email_verified=email_verified,
        phone_verified=phone_verified,
        is_owner=is_owner,
        organization_name=organization_name,
        password_hash=password_hasher.hash(data.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        err_msg = str(exc.orig).lower()
        if "phone" in err_msg:
            raise HTTPException(
                status_code=409, detail="This mobile number is already registered"
            ) from None
        raise HTTPException(status_code=409, detail="This email is already registered") from None
    db.refresh(user)
    return user


@router.post("/register", response_model=UserOutput, status_code=201)
def register(data: RegisterInput, db: Database) -> User:
    """Register a standard attendee account."""
    return _create_user_account(data, db, is_owner=False)


@router.post("/register-owner", response_model=UserOutput, status_code=201)
def register_owner(data: OwnerRegisterInput, db: Database) -> User:
    """Register an event owner / organizer account."""
    return _create_user_account(
        data,
        db,
        is_owner=True,
        organization_name=data.organization_name,
    )


@router.post("/login", response_model=TokenOutput)
def login(data: LoginInput, db: Database) -> TokenOutput:
    """Authenticate credentials and issue an expiring bearer JWT."""
    user = db.scalar(select(User).where(User.email == data.email))
    valid = password_hasher.verify(
        data.password,
        user.password_hash if user is not None else DUMMY_PASSWORD_HASH,
    )
    if user is None or not valid:
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return TokenOutput(access_token=create_access_token(user.id))


@router.get("/me", response_model=UserOutput)
def read_me(user: CurrentUser) -> User:
    """Return the authenticated user's profile."""
    return user
