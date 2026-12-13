"""Timed seat-hold management and per-seat race-safe locking."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Event, SeatAllocation, SeatHold
from app.schemas import (
    EventOutput,
    PriceBreakdownOutput,
    SeatHoldOutput,
    SeatItemOutput,
    SeatMapOutput,
)
from app.services.events import MAX_PG_INT32, get_locked_event
from app.services.pricing import calculate_checkout_quote

SEATS_PER_ROW = 8
MIN_MAP_SLOTS = 24
MAX_MAP_SLOTS = 80


def generate_seat_codes(total_capacity: int) -> list[str]:
    """Generate deterministic row/number seat codes (A1..A8, B1..B8, ...)."""
    clamped = min(max(total_capacity, MIN_MAP_SLOTS), MAX_MAP_SLOTS)
    rows = (clamped + SEATS_PER_ROW - 1) // SEATS_PER_ROW
    codes: list[str] = []
    for r in range(rows):
        row_label = chr(ord("A") + r)
        for col in range(1, SEATS_PER_ROW + 1):
            codes.append(f"{row_label}{col}")
    return codes


def expire_stale_holds(db: Session, event: Event) -> int:
    """Expire past-due active holds on a locked event and restore seat inventory."""
    now = datetime.now(UTC)
    stale_holds = list(
        db.scalars(
            select(SeatHold)
            .where(
                SeatHold.event_id == event.id,
                SeatHold.status == "active",
                SeatHold.expires_at <= now,
            )
            .with_for_update()
        )
    )
    if not stale_holds:
        return 0

    restored = 0
    for hold in stale_holds:
        hold.status = "expired"
        allocations = list(
            db.scalars(
                select(SeatAllocation)
                .where(SeatAllocation.hold_id == hold.id, SeatAllocation.status == "held")
                .with_for_update()
            )
        )
        for alloc in allocations:
            alloc.status = "expired"
        restored += len(hold.seat_codes)

    event.seats_available = min(event.seats_available + restored, MAX_PG_INT32)
    db.flush()
    return restored


def _release_hold_rows(db: Session, event: Event, hold: SeatHold, next_status: str) -> None:
    """Transition an active hold to released/expired and restore seats on locked event."""
    hold.status = next_status
    allocations = list(
        db.scalars(
            select(SeatAllocation)
            .where(SeatAllocation.hold_id == hold.id, SeatAllocation.status == "held")
            .with_for_update()
        )
    )
    for alloc in allocations:
        alloc.status = next_status
    event.seats_available = min(event.seats_available + len(hold.seat_codes), MAX_PG_INT32)
    db.flush()


def serialize_hold(hold: SeatHold, event: Event) -> SeatHoldOutput:
    """Build serialized hold payload with exact pricing breakdown."""
    quote = calculate_checkout_quote(event.ticket_price, len(hold.seat_codes), hold.promo_code)
    return SeatHoldOutput(
        id=hold.id,
        event_id=hold.event_id,
        seat_codes=hold.seat_codes,
        promo_code=quote.promo_code,
        status=hold.status,  # type: ignore[arg-type]
        expires_at=hold.expires_at,
        pricing=PriceBreakdownOutput(
            tickets=quote.tickets,
            promo_code=quote.promo_code,
            base_amount=quote.base_amount,
            discount_amount=quote.discount_amount,
            convenience_fee=quote.convenience_fee,
            gst_amount=quote.gst_amount,
            total_amount=quote.total_amount,
            amount_paise=quote.amount_paise,
        ),
        event=EventOutput.model_validate(event),
    )


def get_event_seat_map(db: Session, event_id: UUID, user_id: UUID) -> SeatMapOutput:
    """Expire stale holds and return live per-seat availability for an event."""
    event = get_locked_event(db, event_id)
    expired_count = expire_stale_holds(db, event)

    active_allocs = list(
        db.scalars(
            select(SeatAllocation).where(
                SeatAllocation.event_id == event.id,
                SeatAllocation.status.in_(("held", "confirmed")),
            )
        )
    )
    my_hold = db.scalar(
        select(SeatHold)
        .where(
            SeatHold.event_id == event.id,
            SeatHold.user_id == user_id,
            SeatHold.status == "active",
        )
        .order_by(SeatHold.created_at.desc())
        .limit(1)
    )
    if expired_count > 0:
        db.commit()
        db.refresh(event)

    my_seat_set = set(my_hold.seat_codes) if my_hold else set()
    alloc_map = {alloc.seat_code: alloc for alloc in active_allocs}
    seat_codes = generate_seat_codes(event.seats_available + len(active_allocs))

    remaining_open = event.seats_available
    seats: list[SeatItemOutput] = []
    for code in seat_codes:
        row, number = code[0], int(code[1:])
        alloc = alloc_map.get(code)
        if alloc is not None:
            if alloc.status == "confirmed":
                seat_status = "confirmed"
            elif code in my_seat_set:
                seat_status = "held_by_me"
            else:
                seat_status = "held"
        elif remaining_open > 0:
            seat_status = "available"
            remaining_open -= 1
        else:
            seat_status = "confirmed"

        seats.append(SeatItemOutput(seat_code=code, row=row, number=number, status=seat_status))

    return SeatMapOutput(
        event=EventOutput.model_validate(event),
        seats=seats,
        active_hold=serialize_hold(my_hold, event) if my_hold else None,
    )


def create_seat_hold(
    db: Session,
    event_id: UUID,
    user_id: UUID,
    seat_codes: list[str],
    promo_code: str | None = None,
) -> SeatHoldOutput:
    """Lock `seat_codes` for `user_id` with a countdown timer and partial-unique protection."""
    event = get_locked_event(db, event_id)
    expire_stale_holds(db, event)

    if event.starts_at <= datetime.now(UTC):
        raise HTTPException(status_code=409, detail="This event has already started")

    previous_holds = list(
        db.scalars(
            select(SeatHold)
            .where(
                SeatHold.event_id == event.id,
                SeatHold.user_id == user_id,
                SeatHold.status == "active",
            )
            .with_for_update()
        )
    )
    for prev in previous_holds:
        _release_hold_rows(db, event, prev, "released")

    if len(seat_codes) > event.seats_available:
        raise HTTPException(status_code=409, detail="Not enough seats available")

    active_allocs = list(
        db.scalars(
            select(SeatAllocation).where(
                SeatAllocation.event_id == event.id,
                SeatAllocation.status.in_(("held", "confirmed")),
            )
        )
    )
    valid_codes = set(generate_seat_codes(event.seats_available + len(active_allocs)))
    for code in seat_codes:
        if code not in valid_codes:
            raise HTTPException(status_code=422, detail=f"Invalid seat code: {code}")

    taken = {alloc.seat_code for alloc in active_allocs}
    conflict = next((code for code in seat_codes if code in taken), None)
    if conflict is not None:
        raise HTTPException(status_code=409, detail=f"Seat unavailable: {conflict}")

    quote = calculate_checkout_quote(event.ticket_price, len(seat_codes), promo_code)
    expires_at = datetime.now(UTC) + timedelta(seconds=get_settings().hold_ttl_seconds)

    event.seats_available -= len(seat_codes)
    hold = SeatHold(
        event_id=event.id,
        user_id=user_id,
        seat_codes=seat_codes,
        promo_code=quote.promo_code,
        status="active",
        expires_at=expires_at,
    )
    db.add(hold)
    db.flush()

    for code in seat_codes:
        db.add(
            SeatAllocation(
                event_id=event.id,
                hold_id=hold.id,
                seat_code=code,
                status="held",
            )
        )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Seat unavailable") from exc

    db.refresh(hold)
    db.refresh(event)
    return serialize_hold(hold, event)


def get_user_hold(db: Session, hold_id: UUID, user_id: UUID) -> SeatHoldOutput:
    """Fetch a hold owned by `user_id`, expiring it automatically if past deadline."""
    hold = db.scalar(select(SeatHold).where(SeatHold.id == hold_id, SeatHold.user_id == user_id))
    if hold is None:
        raise HTTPException(status_code=404, detail="Seat hold not found")

    event = get_locked_event(db, hold.event_id)
    expired_count = expire_stale_holds(db, event)
    if expired_count > 0:
        db.commit()
        db.refresh(hold)
        db.refresh(event)

    return serialize_hold(hold, event)


def update_hold_promo(
    db: Session, hold_id: UUID, user_id: UUID, promo_code: str | None
) -> SeatHoldOutput:
    """Validate and apply or clear a promo code on an active seat hold."""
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

    quote = calculate_checkout_quote(event.ticket_price, len(hold.seat_codes), promo_code)
    hold.promo_code = quote.promo_code
    db.commit()
    db.refresh(hold)
    db.refresh(event)
    return serialize_hold(hold, event)


def release_user_hold(db: Session, hold_id: UUID, user_id: UUID) -> None:
    """Explicitly release an active seat hold and return seats to inventory."""
    hold = db.scalar(select(SeatHold).where(SeatHold.id == hold_id, SeatHold.user_id == user_id))
    if hold is None:
        raise HTTPException(status_code=404, detail="Seat hold not found")
    event = get_locked_event(db, hold.event_id)
    expire_stale_holds(db, event)
    db.refresh(hold)
    if hold.status == "active":
        _release_hold_rows(db, event, hold, "released")
    db.commit()
