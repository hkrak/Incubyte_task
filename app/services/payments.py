"""Sandbox payment order orchestration, HMAC webhook validation, and idempotent capture."""

import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Booking, PaymentOrder, SeatAllocation, SeatHold, WebhookEvent
from app.schemas import WebhookCaptureInput, WebhookResponseOutput
from app.services.bookings import generate_qr_token
from app.services.events import get_locked_event
from app.services.holds import expire_stale_holds
from app.services.pricing import calculate_checkout_quote


def verify_webhook_signature(raw_body: bytes, signature: str | None, secret: str) -> bool:
    """Verify HMAC-SHA256 webhook signature header."""
    if not signature:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip().lower())


def sign_webhook_payload(raw_body: bytes, secret: str) -> str:
    """Compute HMAC-SHA256 signature for sandbox payloads."""
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()


def create_or_reuse_payment_order(
    db: Session,
    hold_id: UUID,
    user_id: UUID,
    provider: str,
) -> PaymentOrder:
    """Create or reuse a sandbox payment order locked to exact server-side paise math."""
    hold = db.scalar(select(SeatHold).where(SeatHold.id == hold_id, SeatHold.user_id == user_id))
    if hold is None:
        raise HTTPException(status_code=404, detail="Seat hold not found")

    event = get_locked_event(db, hold.event_id)
    expire_stale_holds(db, event)
    db.refresh(hold)

    if hold.status != "active":
        db.commit()
        raise HTTPException(
            status_code=409, detail="Seat hold expired. Please re-select your seats."
        )

    quote = calculate_checkout_quote(event.ticket_price, len(hold.seat_codes), hold.promo_code)

    existing = db.scalar(
        select(PaymentOrder)
        .where(
            PaymentOrder.hold_id == hold.id,
            PaymentOrder.user_id == user_id,
            PaymentOrder.status.in_(("created", "dropped")),
        )
        .order_by(PaymentOrder.created_at.desc())
        .limit(1)
    )
    if (
        existing is not None
        and existing.amount_paise == quote.amount_paise
        and existing.promo_code == quote.promo_code
        and existing.provider == provider
    ):
        db.commit()
        return existing

    prefix = "order_rzp_" if provider == "razorpay_sandbox" else "order_cf_"
    order = PaymentOrder(
        hold_id=hold.id,
        user_id=user_id,
        event_id=event.id,
        provider=provider,
        gateway_order_id=f"{prefix}{uuid4().hex[:14]}",
        amount_paise=quote.amount_paise,
        currency="INR",
        promo_code=quote.promo_code,
        base_amount=quote.base_amount,
        discount_amount=quote.discount_amount,
        convenience_fee=quote.convenience_fee,
        gst_amount=quote.gst_amount,
        total_amount=quote.total_amount,
        status="created",
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return order


def drop_payment_order(db: Session, order_id: UUID, user_id: UUID) -> PaymentOrder:
    """Mark payment attempt as dropped while keeping the seat hold active for immediate retry."""
    order = db.scalar(
        select(PaymentOrder).where(PaymentOrder.id == order_id, PaymentOrder.user_id == user_id)
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Payment order not found")

    if order.status in ("captured", "refunded"):
        raise HTTPException(status_code=409, detail="Payment order is already finalized")

    order.status = "dropped"
    db.commit()
    db.refresh(order)
    return order


def _trigger_auto_refund(order: PaymentOrder) -> str:
    """Record a simulated automatic refund ID when late capture cannot claim seats."""
    refund_id = f"rfnd_{uuid4().hex[:14]}"
    order.status = "refunded"
    order.refund_id = refund_id
    return refund_id


def process_capture_webhook(db: Session, payload: WebhookCaptureInput) -> WebhookResponseOutput:
    """Idempotently capture a payment order with 60s grace buffer and auto-refund."""
    existing_event = db.scalar(
        select(WebhookEvent).where(WebhookEvent.idempotency_key == payload.idempotency_key)
    )
    if existing_event is not None:
        order = db.scalar(
            select(PaymentOrder).where(
                PaymentOrder.gateway_order_id == existing_event.gateway_order_id
            )
        )
        booking = db.get(Booking, order.booking_id) if order and order.booking_id else None
        return WebhookResponseOutput(
            status="duplicate_ignored",
            booking_id=booking.id if booking else None,
            qr_token=booking.qr_token if booking else None,
            refund_id=order.refund_id if order else None,
            notification_count=existing_event.notification_count,
        )

    order = db.scalar(
        select(PaymentOrder).where(PaymentOrder.gateway_order_id == payload.gateway_order_id)
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Payment order not found")

    event = get_locked_event(db, order.event_id)
    order = db.scalar(select(PaymentOrder).where(PaymentOrder.id == order.id).with_for_update())
    hold = db.scalar(select(SeatHold).where(SeatHold.id == order.hold_id).with_for_update())

    if payload.amount_paise != order.amount_paise:
        raise HTTPException(status_code=409, detail="Captured amount does not match order amount")

    if order.status == "captured" and order.booking_id is not None:
        booking = db.get(Booking, order.booking_id)
        ledger = WebhookEvent(
            idempotency_key=payload.idempotency_key,
            event_type=payload.event_type,
            gateway_order_id=order.gateway_order_id,
            gateway_payment_id=payload.gateway_payment_id,
            result_status="duplicate_ignored",
            notification_count=1,
        )
        db.add(ledger)
        db.commit()
        return WebhookResponseOutput(
            status="duplicate_ignored",
            booking_id=booking.id if booking else None,
            qr_token=booking.qr_token if booking else None,
            refund_id=None,
            notification_count=1,
        )

    expire_stale_holds(db, event)
    db.refresh(hold)

    now = datetime.now(UTC)
    grace_deadline = hold.expires_at + timedelta(seconds=get_settings().payment_grace_seconds)
    order.gateway_payment_id = payload.gateway_payment_id

    if event.starts_at <= now:
        refund_id = _trigger_auto_refund(order)
        result_status = "auto_refunded"
        booking = None
    elif hold.status == "active" and now <= grace_deadline:
        booking = _finalize_hold_booking(db, event, hold, order, next_alloc_status="confirmed")
        result_status = "captured"
        refund_id = None
    elif hold.status == "expired" and now <= grace_deadline:
        # Within grace window: verify all seats are still unallocated and inventory allows reclaim.
        conflicting = db.scalar(
            select(SeatAllocation.id)
            .where(
                SeatAllocation.event_id == event.id,
                SeatAllocation.seat_code.in_(hold.seat_codes),
                SeatAllocation.status.in_(("held", "confirmed")),
            )
            .limit(1)
        )
        if conflicting is None and event.seats_available >= len(hold.seat_codes):
            event.seats_available -= len(hold.seat_codes)
            booking = _finalize_hold_booking(
                db, event, hold, order, next_alloc_status="confirmed", reclaim_allocations=True
            )
            result_status = "captured_in_grace"
            refund_id = None
        else:
            refund_id = _trigger_auto_refund(order)
            result_status = "auto_refunded"
            booking = None
    else:
        refund_id = _trigger_auto_refund(order)
        result_status = "auto_refunded"
        booking = None

    ledger = WebhookEvent(
        idempotency_key=payload.idempotency_key,
        event_type=payload.event_type,
        gateway_order_id=order.gateway_order_id,
        gateway_payment_id=payload.gateway_payment_id,
        result_status=result_status,
        notification_count=1,
    )
    db.add(ledger)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(WebhookEvent).where(WebhookEvent.idempotency_key == payload.idempotency_key)
        )
        existing_order = db.scalar(
            select(PaymentOrder).where(PaymentOrder.gateway_order_id == payload.gateway_order_id)
        )
        existing_booking = (
            db.get(Booking, existing_order.booking_id)
            if existing_order and existing_order.booking_id
            else None
        )
        return WebhookResponseOutput(
            status="duplicate_ignored",
            booking_id=existing_booking.id if existing_booking else None,
            qr_token=existing_booking.qr_token if existing_booking else None,
            refund_id=existing_order.refund_id if existing_order else None,
            notification_count=existing.notification_count if existing else 1,
        )

    return WebhookResponseOutput(
        status=result_status,  # type: ignore[arg-type]
        booking_id=booking.id if booking else None,
        qr_token=booking.qr_token if booking else None,
        refund_id=refund_id,
        notification_count=1,
    )


def _finalize_hold_booking(
    db: Session,
    event,
    hold: SeatHold,
    order: PaymentOrder,
    next_alloc_status: str,
    reclaim_allocations: bool = False,
) -> Booking:
    """Confirm seat allocations, mark hold/order captured, and create Booking with QR token."""
    booking = Booking(
        user_id=order.user_id,
        event_id=event.id,
        tickets=len(hold.seat_codes),
        base_amount=order.base_amount,
        discount_amount=order.discount_amount,
        convenience_fee=order.convenience_fee,
        gst_amount=order.gst_amount,
        total_price=order.total_amount,
        seat_codes=hold.seat_codes,
        qr_token=generate_qr_token(),
        status="confirmed",
    )
    db.add(booking)
    db.flush()

    allocations = list(
        db.scalars(
            select(SeatAllocation).where(SeatAllocation.hold_id == hold.id).with_for_update()
        )
    )
    for alloc in allocations:
        if reclaim_allocations or alloc.status == "held":
            alloc.status = next_alloc_status
            alloc.booking_id = booking.id

    hold.status = "confirmed"
    order.status = "captured"
    order.booking_id = booking.id
    return booking
