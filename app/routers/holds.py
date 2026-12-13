"""Event seat map and timed seat hold endpoints."""

from uuid import UUID

from fastapi import APIRouter, Response

from app.dependencies import CurrentUser, Database
from app.schemas import PromoUpdateInput, SeatHoldInput, SeatHoldOutput, SeatMapOutput
from app.services.holds import (
    create_seat_hold,
    get_event_seat_map,
    get_user_hold,
    release_user_hold,
    update_hold_promo,
)

router = APIRouter(prefix="/api", tags=["Seat Holds"])


@router.get("/events/{event_id}/seats", response_model=SeatMapOutput)
def event_seat_map(event_id: UUID, db: Database, user: CurrentUser) -> SeatMapOutput:
    """Fetch live per-seat availability and caller's active hold for an event."""
    return get_event_seat_map(db, event_id, user.id)


@router.post("/events/{event_id}/holds", response_model=SeatHoldOutput, status_code=201)
def create_hold(
    event_id: UUID, data: SeatHoldInput, db: Database, user: CurrentUser
) -> SeatHoldOutput:
    """Lock specific seats for the signed-in user with a countdown timer."""
    return create_seat_hold(db, event_id, user.id, data.seat_codes, data.promo_code)


@router.get("/holds/{hold_id}", response_model=SeatHoldOutput)
def get_hold(hold_id: UUID, db: Database, user: CurrentUser) -> SeatHoldOutput:
    """Fetch a seat hold owned by the caller (refresh-safe)."""
    return get_user_hold(db, hold_id, user.id)


@router.post("/holds/{hold_id}/promo", response_model=SeatHoldOutput)
def apply_hold_promo(
    hold_id: UUID, data: PromoUpdateInput, db: Database, user: CurrentUser
) -> SeatHoldOutput:
    """Apply or remove a promo code on an active seat hold."""
    return update_hold_promo(db, hold_id, user.id, data.promo_code)


@router.delete("/holds/{hold_id}", status_code=204)
def delete_hold(hold_id: UUID, db: Database, user: CurrentUser) -> Response:
    """Explicitly release an active seat hold."""
    release_user_hold(db, hold_id, user.id)
    return Response(status_code=204)
