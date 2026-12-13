"""Pydantic schemas for request validation and response serialization."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

NormalizedEmail = Annotated[
    EmailStr,
    BeforeValidator(lambda v: v.strip().lower() if isinstance(v, str) else v),
]
TrimmedName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Category = Literal["concert", "conference", "sports", "theatre"]
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2, allow_inf_nan=False)]
PositiveCount = Annotated[int, Field(strict=True, ge=1, le=1_000_000)]
SeatCode = Annotated[
    str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=2, max_length=16)
]


class StrictInputModel(BaseModel):
    """Base model for incoming payloads; rejects unrecognized fields."""

    model_config = ConfigDict(extra="forbid")


class RegisterInput(StrictInputModel):
    """Public attendee registration payload with optional email/mobile OTP verification."""

    name: TrimmedName
    email: NormalizedEmail
    password: str = Field(min_length=10, max_length=128)
    phone_number: str | None = Field(default=None, max_length=20)
    email_verification_token: str | None = Field(default=None, max_length=64)
    phone_verification_token: str | None = Field(default=None, max_length=64)


class OwnerRegisterInput(RegisterInput):
    """Public event-owner registration payload with organization/host name."""

    organization_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=160)
    ]


class LoginInput(StrictInputModel):
    """Credential login payload."""

    email: NormalizedEmail
    password: str = Field(min_length=1, max_length=128)


class UserOutput(BaseModel):
    """Public user profile representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str
    phone_number: str | None = None
    email_verified: bool = False
    phone_verified: bool = False
    is_admin: bool
    is_owner: bool = False
    organization_name: str | None = None


class OtpSendInput(StrictInputModel):
    """Request to send a 6-digit OTP to email or mobile number."""

    channel: Literal["email", "phone"]
    target: str = Field(min_length=3, max_length=254)


class OtpSendOutput(BaseModel):
    """OTP dispatch response with sandbox preview code for local verification."""

    channel: Literal["email", "phone"]
    target: str
    expires_in_seconds: int
    sandbox_otp: str


class OtpVerifyInput(StrictInputModel):
    """Verify a 6-digit OTP code for email or mobile number."""

    channel: Literal["email", "phone"]
    target: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class OtpVerifyOutput(BaseModel):
    """OTP verification result containing single-use registration token."""

    verified: bool
    channel: Literal["email", "phone"]
    target: str
    verification_token: str


class TokenOutput(BaseModel):
    """Bearer JWT response."""

    access_token: str
    token_type: str = "bearer"


class EventInput(StrictInputModel):
    """Event create/update payload; codes are normalized to uppercase."""

    event_code: Annotated[
        str,
        StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=40),
    ]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    venue: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    category: Category
    starts_at: AwareDatetime
    ticket_price: Money
    seats_available: int = Field(strict=True, ge=0, le=1_000_000)


class EventOutput(EventInput):
    """Serialized event response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    seats_available: int
    owner_id: UUID | None = None


class AddSeatsInput(StrictInputModel):
    """Payload to add seat inventory to an existing event."""

    seats: PositiveCount


class EventFilters(StrictInputModel):
    """Optional search filters and pagination parameters."""

    name: str | None = Field(default=None, min_length=1, max_length=160)
    venue: str | None = Field(default=None, min_length=1, max_length=200)
    category: Category | None = None
    date_from: AwareDatetime | None = None
    date_to: AwareDatetime | None = None
    min_price: Money | None = None
    max_price: Money | None = None
    limit: int = Field(default=24, ge=1, le=100)
    offset: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        """Reject inverted date or price intervals."""
        if (
            self.date_from is not None
            and self.date_to is not None
            and self.date_from > self.date_to
        ):
            raise ValueError("date_from must be before or equal to date_to")
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("min_price must be less than or equal to max_price")
        return self


class BookingInput(StrictInputModel):
    """Ticket reservation payload."""

    tickets: PositiveCount


class BookingOutput(BaseModel):
    """Serialized booking response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    event_id: UUID
    tickets: int
    base_amount: Decimal = Decimal("0.00")
    discount_amount: Decimal = Decimal("0.00")
    convenience_fee: Decimal = Decimal("0.00")
    gst_amount: Decimal = Decimal("0.00")
    total_price: Decimal
    seat_codes: list[str] = []
    qr_token: str | None = None
    checked_in_at: datetime | None = None
    booked_at: datetime
    status: Literal["confirmed", "cancelled"]
    event: EventOutput


class SeatItemOutput(BaseModel):
    """Single seat status on an event's interactive seat map."""

    seat_code: str
    row: str
    number: int
    status: Literal["available", "held", "held_by_me", "confirmed"]


class PriceBreakdownOutput(BaseModel):
    """Detailed checkout fare, discount, convenience fee, and GST breakdown."""

    tickets: int
    promo_code: str | None = None
    base_amount: Decimal
    discount_amount: Decimal
    convenience_fee: Decimal
    gst_amount: Decimal
    total_amount: Decimal
    amount_paise: int


class SeatHoldInput(StrictInputModel):
    """Request to lock specific seats on an event."""

    seat_codes: list[SeatCode] = Field(min_length=1, max_length=20)
    promo_code: str | None = Field(default=None, max_length=32)

    @model_validator(mode="after")
    def unique_seats(self) -> Self:
        """Ensure no duplicate seat IDs in one hold request."""
        if len(set(self.seat_codes)) != len(self.seat_codes):
            raise ValueError("Duplicate seat codes are not allowed")
        return self


class PromoUpdateInput(StrictInputModel):
    """Apply or clear a promo code on an active seat hold."""

    promo_code: str | None = Field(default=None, max_length=32)


class SeatHoldOutput(BaseModel):
    """Serialized timed seat hold with server pricing breakdown."""

    id: UUID
    event_id: UUID
    seat_codes: list[str]
    promo_code: str | None = None
    status: Literal["active", "expired", "confirmed", "released"]
    expires_at: datetime
    pricing: PriceBreakdownOutput
    event: EventOutput


class SeatMapOutput(BaseModel):
    """Event seat map along with the caller's active hold, if any."""

    event: EventOutput
    seats: list[SeatItemOutput]
    active_hold: SeatHoldOutput | None = None


class PaymentOrderInput(StrictInputModel):
    """Create or reuse a sandbox payment order for a seat hold."""

    provider: Literal["razorpay_sandbox", "cashfree_sandbox"] = "razorpay_sandbox"


class PaymentOrderOutput(BaseModel):
    """Serialized sandbox payment order."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    hold_id: UUID
    event_id: UUID
    provider: str
    gateway_order_id: str
    gateway_payment_id: str | None = None
    amount_paise: int
    currency: str
    promo_code: str | None = None
    base_amount: Decimal
    discount_amount: Decimal
    convenience_fee: Decimal
    gst_amount: Decimal
    total_amount: Decimal
    status: Literal["created", "dropped", "captured", "refunded", "failed"]
    refund_id: str | None = None
    booking_id: UUID | None = None


class WebhookCaptureInput(StrictInputModel):
    """Incoming payment.captured webhook payload."""

    idempotency_key: str = Field(min_length=1, max_length=128)
    event_type: Literal["payment.captured"]
    gateway_order_id: str = Field(min_length=1, max_length=64)
    gateway_payment_id: str = Field(min_length=1, max_length=64)
    amount_paise: int = Field(ge=0)


class WebhookResponseOutput(BaseModel):
    """Idempotent webhook processing result."""

    status: Literal["captured", "captured_in_grace", "auto_refunded", "duplicate_ignored"]
    booking_id: UUID | None = None
    qr_token: str | None = None
    refund_id: str | None = None
    notification_count: int


class ScanInput(StrictInputModel):
    """Gate QR scanner validation input."""

    qr_token: str = Field(min_length=3, max_length=64)


class ScanOutput(BaseModel):
    """Gate QR scanner validation result."""

    scan_status: Literal["VALID", "ALREADY_SCANNED", "CANCELLED"]
    booking_id: UUID
    event_name: str
    attendee_name: str
    tickets: int
    seat_codes: list[str]
    checked_in_at: datetime | None = None
