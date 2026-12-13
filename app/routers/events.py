"""Event discovery and admin management endpoints."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import select

from app.dependencies import AdminUser, CurrentUser, Database
from app.models import Booking, Event
from app.schemas import AddSeatsInput, EventFilters, EventInput, EventOutput
from app.services.events import (
    MAX_PG_INT32,
    commit_event,
    get_locked_event,
    query_upcoming_events,
)

router = APIRouter(prefix="/api/events", tags=["Events"])


@router.post("", response_model=EventOutput, status_code=201)
def create_event(data: EventInput, db: Database, _admin: AdminUser) -> Event:
    """Create a new event (admin only)."""
    return commit_event(db, Event(**data.model_dump()))


@router.get("", response_model=list[EventOutput])
@router.get("/search", response_model=list[EventOutput])
def list_or_search_events(
    filters: Annotated[EventFilters, Query()],
    db: Database,
    _user: CurrentUser,
) -> list[Event]:
    """List upcoming events or search with optional filters."""
    return query_upcoming_events(db, filters)


@router.get("/{event_id}", response_model=EventOutput)
def get_event(event_id: UUID, db: Database, _user: CurrentUser) -> Event:
    """Fetch a single event by UUID."""
    event = db.get(Event, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event


@router.put("/{event_id}", response_model=EventOutput)
def update_event(event_id: UUID, data: EventInput, db: Database, _admin: AdminUser) -> Event:
    """Update an existing event's attributes (admin only)."""
    event = get_locked_event(db, event_id)
    if data.starts_at <= datetime.now(UTC) and db.scalar(
        select(Booking.id)
        .where(Booking.event_id == event_id, Booking.status == "confirmed")
        .limit(1)
    ):
        raise HTTPException(
            status_code=409,
            detail="An event with confirmed bookings cannot move into the past",
        )
    for field, value in data.model_dump().items():
        setattr(event, field, value)
    return commit_event(db, event)


@router.delete("/{event_id}", status_code=204)
def delete_event(event_id: UUID, db: Database, _admin: AdminUser) -> Response:
    """Delete an unbooked event (admin only)."""
    event = get_locked_event(db, event_id)
    if db.scalar(select(Booking.id).where(Booking.event_id == event_id).limit(1)):
        raise HTTPException(status_code=409, detail="Events with booking history cannot be deleted")
    db.delete(event)
    db.commit()
    return Response(status_code=204)


@router.post("/{event_id}/add-seats", response_model=EventOutput)
def add_seats(event_id: UUID, data: AddSeatsInput, db: Database, _admin: AdminUser) -> Event:
    """Increment available seats on an event (admin only)."""
    event = get_locked_event(db, event_id)
    if event.seats_available + data.seats > MAX_PG_INT32:
        raise HTTPException(
            status_code=409, detail="Seat inventory would exceed the supported limit"
        )
    event.seats_available += data.seats
    return commit_event(db, event)
