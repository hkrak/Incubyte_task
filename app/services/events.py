"""Event domain operations: row-level locking, persistence, and search."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Event
from app.schemas import EventFilters

MAX_PG_INT32 = 2_147_483_647


def get_locked_event(db: Session, event_id: UUID) -> Event:
    """Load an event with a `FOR UPDATE` row lock; raise 404 if missing."""
    event = db.scalar(
        select(Event)
        .where(Event.id == event_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event


def commit_event(db: Session, event: Event) -> Event:
    """Persist an event and translate duplicate `event_code` errors into HTTP 409."""
    db.add(event)
    try:
        db.commit()
    except IntegrityError as err:
        db.rollback()
        if getattr(err.orig, "sqlstate", None) != "23505":
            raise
        raise HTTPException(status_code=409, detail="This event code is already in use") from None
    db.refresh(event)
    return event


def query_upcoming_events(db: Session, filters: EventFilters) -> list[Event]:
    """Return upcoming events matching all provided filters ordered soonest first."""
    stmt = select(Event).where(Event.starts_at > datetime.now(UTC))
    if filters.name:
        stmt = stmt.where(Event.name.icontains(filters.name, autoescape=True))
    if filters.venue:
        stmt = stmt.where(Event.venue.icontains(filters.venue, autoescape=True))
    if filters.category:
        stmt = stmt.where(Event.category == filters.category)
    if filters.date_from is not None:
        stmt = stmt.where(Event.starts_at >= filters.date_from)
    if filters.date_to is not None:
        stmt = stmt.where(Event.starts_at <= filters.date_to)
    if filters.min_price is not None:
        stmt = stmt.where(Event.ticket_price >= filters.min_price)
    if filters.max_price is not None:
        stmt = stmt.where(Event.ticket_price <= filters.max_price)
    return list(
        db.scalars(
            stmt.order_by(Event.starts_at, Event.id).limit(filters.limit).offset(filters.offset)
        )
    )
