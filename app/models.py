"""SQLAlchemy ORM models with database-level integrity constraints."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class User(Base):
    """Registered user account; `is_admin` controls event management privileges."""

    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("phone_number", name="uq_users_phone_number"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    phone_number: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email_verified: Mapped[bool] = mapped_column(default=False, server_default="false")
    phone_verified: Mapped[bool] = mapped_column(default=False, server_default="false")
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(default=False, server_default="false")
    is_owner: Mapped[bool] = mapped_column(default=False, server_default="false")
    organization_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Event(Base):
    """Bookable event with non-negative price and available seats."""

    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint("ticket_price >= 0", name="event_price_nonnegative"),
        CheckConstraint("seats_available >= 0", name="event_seats_nonnegative"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    event_code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    venue: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(30), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    ticket_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    seats_available: Mapped[int]
    owner_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL", name="fk_events_owner_id_users"),
        nullable=True,
        index=True,
    )


class Booking(Base):
    """Ticket reservation; cancelled rows are preserved for audit history."""

    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint("tickets >= 1", name="booking_tickets_positive"),
        CheckConstraint("total_price >= 0", name="booking_total_nonnegative"),
        CheckConstraint("status IN ('confirmed', 'cancelled')", name="booking_status_valid"),
        UniqueConstraint("qr_token", name="uq_bookings_qr_token"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    event_id: Mapped[UUID] = mapped_column(ForeignKey("events.id", ondelete="RESTRICT"), index=True)
    tickets: Mapped[int]
    base_amount: Mapped[Decimal] = mapped_column(
        Numeric(20, 2), default=Decimal("0.00"), server_default="0.00"
    )
    discount_amount: Mapped[Decimal] = mapped_column(
        Numeric(20, 2), default=Decimal("0.00"), server_default="0.00"
    )
    convenience_fee: Mapped[Decimal] = mapped_column(
        Numeric(20, 2), default=Decimal("0.00"), server_default="0.00"
    )
    gst_amount: Mapped[Decimal] = mapped_column(
        Numeric(20, 2), default=Decimal("0.00"), server_default="0.00"
    )
    total_price: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    seat_codes: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    qr_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    status: Mapped[str] = mapped_column(String(20), default="confirmed", server_default="confirmed")
    event: Mapped[Event] = relationship()


class SeatHold(Base):
    """Timed seat reservation hold created during checkout."""

    __tablename__ = "seat_holds"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'expired', 'confirmed', 'released')",
            name="seat_hold_status_valid",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    event_id: Mapped[UUID] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    seat_codes: Mapped[list[str]] = mapped_column(JSON, default=list)
    promo_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="active", server_default="active")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SeatAllocation(Base):
    """Per-seat lock/ownership row with partial unique active-seat constraint."""

    __tablename__ = "seat_allocations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('held', 'confirmed', 'released', 'expired')",
            name="seat_allocation_status_valid",
        ),
        Index(
            "uq_active_event_seat",
            "event_id",
            "seat_code",
            unique=True,
            postgresql_where=text("status IN ('held', 'confirmed')"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    event_id: Mapped[UUID] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    hold_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("seat_holds.id", ondelete="SET NULL"), nullable=True, index=True
    )
    booking_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True, index=True
    )
    seat_code: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(20), default="held", server_default="held")


class PaymentOrder(Base):
    """Sandbox payment gateway order tracking exact paise totals and refund state."""

    __tablename__ = "payment_orders"
    __table_args__ = (
        CheckConstraint("amount_paise >= 0", name="payment_order_paise_nonnegative"),
        CheckConstraint(
            "status IN ('created', 'dropped', 'captured', 'refunded', 'failed')",
            name="payment_order_status_valid",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    hold_id: Mapped[UUID] = mapped_column(
        ForeignKey("seat_holds.id", ondelete="RESTRICT"), index=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    event_id: Mapped[UUID] = mapped_column(ForeignKey("events.id", ondelete="RESTRICT"), index=True)
    provider: Mapped[str] = mapped_column(String(32), default="razorpay_sandbox")
    gateway_order_id: Mapped[str] = mapped_column(String(64), unique=True)
    gateway_payment_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    amount_paise: Mapped[int]
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR")
    promo_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    base_amount: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    convenience_fee: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    total_amount: Mapped[Decimal] = mapped_column(Numeric(20, 2))
    status: Mapped[str] = mapped_column(String(20), default="created", server_default="created")
    refund_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    booking_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class WebhookEvent(Base):
    """Idempotency ledger for incoming payment gateway webhook deliveries."""

    __tablename__ = "webhook_events"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True)
    event_type: Mapped[str] = mapped_column(String(64))
    gateway_order_id: Mapped[str] = mapped_column(String(64), index=True)
    gateway_payment_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    result_status: Mapped[str] = mapped_column(String(32))
    notification_count: Mapped[int] = mapped_column(default=0, server_default="0")
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class OtpVerification(Base):
    """Timed 6-digit OTP verification records for email and mobile registration."""

    __tablename__ = "otp_verifications"
    __table_args__ = (
        CheckConstraint("channel IN ('email', 'phone')", name="otp_channel_valid"),
        UniqueConstraint("verification_token", name="uq_otp_verification_token"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    channel: Mapped[str] = mapped_column(String(16), index=True)
    target: Mapped[str] = mapped_column(String(254), index=True)
    code_hash: Mapped[str] = mapped_column(String(128))
    verified: Mapped[bool] = mapped_column(default=False, server_default="false")
    verification_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
