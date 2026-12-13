"""Transactional ticket booking, cancellation, and QR check-in with consistent row locking."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Booking, Event, SeatAllocation, User
from app.schemas import ScanOutput
from app.services.events import MAX_PG_INT32, get_locked_event
from app.services.holds import expire_stale_holds


def generate_qr_token() -> str:
    """Create a unique QR validation token for a booking."""
    return f"EP-{uuid4().hex[:12].upper()}"


def reserve_tickets(db: Session, event_id: UUID, user_id: UUID, tickets: int) -> Booking:
    """Book `tickets` for `user_id` under an exclusive row lock on the event."""
    event = get_locked_event(db, event_id)
    expire_stale_holds(db, event)
    if event.starts_at <= datetime.now(UTC):
        raise HTTPException(status_code=409, detail="This event has already started")
    if tickets > event.seats_available:
        raise HTTPException(status_code=409, detail="Not enough seats available")
    event.seats_available -= tickets
    total = event.ticket_price * tickets
    booking = Booking(
        user_id=user_id,
        event_id=event.id,
        tickets=tickets,
        base_amount=total,
        total_price=total,
        qr_token=generate_qr_token(),
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def cancel_user_booking(db: Session, booking_id: UUID, user_id: UUID) -> Booking:
    """Cancel a booking owned by `user_id` and return tickets to the event."""
    event_id = db.scalar(
        select(Booking.event_id).where(Booking.id == booking_id, Booking.user_id == user_id)
    )
    if event_id is None:
        raise HTTPException(status_code=404, detail="Booking not found")
    # Always lock Event before Booking to match reserve_tickets and prevent deadlocks.
    event = get_locked_event(db, event_id)
    booking = db.scalar(select(Booking).where(Booking.id == booking_id).with_for_update())
    if booking.status == "cancelled":
        raise HTTPException(status_code=409, detail="This booking has already been cancelled")
    if event.starts_at <= datetime.now(UTC):
        raise HTTPException(
            status_code=409, detail="Bookings cannot be cancelled after the event starts"
        )
    if event.seats_available + booking.tickets > MAX_PG_INT32:
        raise HTTPException(
            status_code=409, detail="Seat inventory would exceed the supported limit"
        )
    booking.status = "cancelled"
    event.seats_available += booking.tickets

    allocations = list(
        db.scalars(
            select(SeatAllocation)
            .where(SeatAllocation.booking_id == booking.id, SeatAllocation.status == "confirmed")
            .with_for_update()
        )
    )
    for alloc in allocations:
        alloc.status = "released"

    db.commit()
    db.refresh(booking)
    return booking


def scan_booking_qr(db: Session, qr_token: str, scanner: User | None = None) -> ScanOutput:
    """Validate a gate QR token once (VALID) and flag repeat scans (ALREADY_SCANNED)."""
    normalized = qr_token.strip().upper()
    booking = db.scalar(select(Booking).where(Booking.qr_token == normalized).with_for_update())
    if booking is None:
        raise HTTPException(status_code=404, detail="Ticket QR code not found")

    event = db.get(Event, booking.event_id)
    if (
        scanner is not None
        and not scanner.is_admin
        and (event is None or event.owner_id != scanner.id)
    ):
        raise HTTPException(status_code=403, detail="You can only scan tickets for your own events")

    if scanner is not None and not scanner.is_admin and (event is None or event.owner_id != scanner.id):
        raise HTTPException(
            status_code=403, detail="You can only scan tickets for your own events"
        )

    attendee = db.get(User, booking.user_id)
    event_name = event.name if event else "Event"
    attendee_name = attendee.name if attendee else "Attendee"

    if booking.status == "cancelled":
        return ScanOutput(
            scan_status="CANCELLED",
            booking_id=booking.id,
            event_name=event_name,
            attendee_name=attendee_name,
            tickets=booking.tickets,
            seat_codes=booking.seat_codes or [],
            checked_in_at=booking.checked_in_at,
        )

    if booking.checked_in_at is not None:
        return ScanOutput(
            scan_status="ALREADY_SCANNED",
            booking_id=booking.id,
            event_name=event_name,
            attendee_name=attendee_name,
            tickets=booking.tickets,
            seat_codes=booking.seat_codes or [],
            checked_in_at=booking.checked_in_at,
        )

    booking.checked_in_at = datetime.now(UTC)
    db.commit()
    db.refresh(booking)
    return ScanOutput(
        scan_status="VALID",
        booking_id=booking.id,
        event_name=event_name,
        attendee_name=attendee_name,
        tickets=booking.tickets,
        seat_codes=booking.seat_codes or [],
        checked_in_at=booking.checked_in_at,
    )
