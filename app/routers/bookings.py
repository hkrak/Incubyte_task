"""Booking, cancellation, and gate QR scanner HTTP endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.dependencies import CurrentUser, Database, EventManagerUser
from app.models import Booking
from app.schemas import BookingInput, BookingOutput, ScanInput, ScanOutput
from app.services.bookings import cancel_user_booking, reserve_tickets, scan_booking_qr

router = APIRouter(prefix="/api", tags=["Bookings"])


@router.post("/events/{event_id}/book", response_model=BookingOutput, status_code=201)
def book_event(event_id: UUID, data: BookingInput, db: Database, user: CurrentUser) -> Booking:
    """Book tickets for the signed-in user."""
    return reserve_tickets(db, event_id, user.id, data.tickets)


@router.get("/bookings/me", response_model=list[BookingOutput])
def list_my_bookings(
    db: Database,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 24,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[Booking]:
    """List the caller's bookings, newest first."""
    return list(
        db.scalars(
            select(Booking)
            .where(Booking.user_id == user.id)
            .options(selectinload(Booking.event))
            .order_by(Booking.booked_at.desc(), Booking.id)
            .limit(limit)
            .offset(offset)
        )
    )


@router.post("/bookings/{booking_id}/cancel", response_model=BookingOutput)
def cancel_booking(booking_id: UUID, db: Database, user: CurrentUser) -> Booking:
    """Cancel one of the caller's confirmed future bookings."""
    return cancel_user_booking(db, booking_id, user.id)


@router.post("/bookings/scan", response_model=ScanOutput)
def scan_qr_code(data: ScanInput, db: Database, manager: EventManagerUser) -> ScanOutput:
    """Validate a gate QR token once (VALID) and flag repeat scans (ALREADY_SCANNED)."""
    return scan_booking_qr(db, data.qr_token, scanner=manager)
