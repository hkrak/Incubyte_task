"""Transactional ticket booking and cancellation with consistent row locking."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Booking
from app.services.events import MAX_PG_INT32, get_locked_event


def reserve_tickets(db: Session, event_id: UUID, user_id: UUID, tickets: int) -> Booking:
    """Book `tickets` for `user_id` under an exclusive row lock on the event."""
    event = get_locked_event(db, event_id)
    if event.starts_at <= datetime.now(UTC):
        raise HTTPException(status_code=409, detail="This event has already started")
    if tickets > event.seats_available:
        raise HTTPException(status_code=409, detail="Not enough seats available")
    event.seats_available -= tickets
    booking = Booking(
        user_id=user_id,
        event_id=event.id,
        tickets=tickets,
        total_price=event.ticket_price * tickets,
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
    db.commit()
    db.refresh(booking)
    return booking
