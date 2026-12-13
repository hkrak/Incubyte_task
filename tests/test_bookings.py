"""TDD specifications for ticket booking, cancellation, and concurrency safety."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient


def test_book_tickets_persists_record_price_snapshot_and_deducts_seats(
    client, admin_headers, attendee_headers, created_event, sample_event_payload
):
    res = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 3},
        headers=attendee_headers,
    )
    assert res.status_code == 201
    booking = res.json()
    assert booking["tickets"] == 3
    assert Decimal(booking["total_price"]) == Decimal("2998.50")
    assert booking["status"] == "confirmed"
    assert booking["booked_at"]

    event_after = client.get(f"/api/events/{created_event['id']}", headers=attendee_headers).json()
    assert event_after["seats_available"] == 17

    # Price change on event must not alter existing booking total_price.
    client.put(
        f"/api/events/{created_event['id']}",
        json={**sample_event_payload, "ticket_price": "2000.00"},
        headers=admin_headers,
    )
    mine = client.get("/api/bookings/me", headers=attendee_headers).json()
    assert len(mine) == 1
    assert Decimal(mine[0]["total_price"]) == Decimal("2998.50")


@pytest.mark.parametrize("bad_tickets", [0, -2, 1.5, "2", True])
def test_invalid_ticket_counts_are_rejected_without_changing_seats(
    client, attendee_headers, created_event, bad_tickets
):
    res = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": bad_tickets},
        headers=attendee_headers,
    )
    assert res.status_code == 422
    event_after = client.get(f"/api/events/{created_event['id']}", headers=attendee_headers).json()
    assert event_after["seats_available"] == 20


def test_exceeding_available_seats_or_booking_past_event_returns_409(
    client, admin_headers, attendee_headers, created_event, sample_event_payload
):
    over = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 21},
        headers=attendee_headers,
    )
    assert over.status_code == 409
    assert (
        client.get(f"/api/events/{created_event['id']}", headers=attendee_headers).json()[
            "seats_available"
        ]
        == 20
    )

    past_event = client.post(
        "/api/events",
        json={
            **sample_event_payload,
            "event_code": "OLD-01",
            "starts_at": (datetime.now(UTC) - timedelta(minutes=5)).isoformat(),
        },
        headers=admin_headers,
    ).json()
    past_book = client.post(
        f"/api/events/{past_event['id']}/book",
        json={"tickets": 1},
        headers=attendee_headers,
    )
    assert past_book.status_code == 409


def test_cancel_booking_restores_seats_once_and_enforces_ownership(
    client, auth_headers, created_event
):
    owner = auth_headers("owner@example.com")
    other = auth_headers("other@example.com")

    booking = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 4},
        headers=owner,
    ).json()

    # Other user cannot cancel or see owner's booking.
    assert client.get("/api/bookings/me", headers=other).json() == []
    assert client.post(f"/api/bookings/{booking['id']}/cancel", headers=other).status_code == 404

    cancelled = client.post(f"/api/bookings/{booking['id']}/cancel", headers=owner)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert (
        client.get(f"/api/events/{created_event['id']}", headers=owner).json()["seats_available"]
        == 20
    )

    # Cannot cancel twice.
    second = client.post(f"/api/bookings/{booking['id']}/cancel", headers=owner)
    assert second.status_code == 409
    assert (
        client.get(f"/api/events/{created_event['id']}", headers=owner).json()["seats_available"]
        == 20
    )


def test_cannot_cancel_after_event_starts(
    client, admin_headers, attendee_headers, created_event, db
):
    from sqlalchemy import text

    booking = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 2},
        headers=attendee_headers,
    ).json()
    db.execute(
        text("UPDATE events SET starts_at = :past WHERE id = :id"),
        {"past": datetime.now(UTC) - timedelta(minutes=1), "id": created_event["id"]},
    )
    db.commit()

    res = client.post(
        f"/api/bookings/{booking['id']}/cancel",
        headers=attendee_headers,
    )
    assert res.status_code == 409


def test_event_with_booking_history_cannot_be_deleted_or_moved_past(
    client, admin_headers, attendee_headers, created_event, sample_event_payload
):
    booking = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 1},
        headers=attendee_headers,
    ).json()
    move_past = client.put(
        f"/api/events/{created_event['id']}",
        json={
            **sample_event_payload,
            "starts_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
        },
        headers=admin_headers,
    )
    assert move_past.status_code == 409

    # Even after cancelling, event has booking history and cannot be deleted.
    assert (
        client.post(f"/api/bookings/{booking['id']}/cancel", headers=attendee_headers).status_code
        == 200
    )
    assert (
        client.delete(f"/api/events/{created_event['id']}", headers=admin_headers).status_code
        == 409
    )


def test_booking_and_cancellation_require_auth_and_handle_404(client, attendee_headers):
    missing = uuid4()
    assert client.get("/api/bookings/me").status_code == 401
    assert client.post(f"/api/events/{missing}/book", json={"tickets": 1}).status_code == 401
    assert (
        client.post(
            f"/api/events/{missing}/book", json={"tickets": 1}, headers=attendee_headers
        ).status_code
        == 404
    )
    assert (
        client.post(f"/api/bookings/{missing}/cancel", headers=attendee_headers).status_code == 404
    )


def test_concurrent_bookings_never_oversell(
    fastapi_app, admin_headers, auth_headers, sample_event_payload
):
    with TestClient(fastapi_app) as setup_client:
        tight_event = setup_client.post(
            "/api/events",
            json={**sample_event_payload, "event_code": "RACE-1", "seats_available": 3},
            headers=admin_headers,
        ).json()
    user_a = auth_headers("race-a@example.com")
    user_b = auth_headers("race-b@example.com")

    def attempt_book(headers):
        with TestClient(fastapi_app) as c:
            return c.post(
                f"/api/events/{tight_event['id']}/book",
                json={"tickets": 2},
                headers=headers,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(attempt_book, [user_a, user_b]))

    assert statuses == [201, 409]
    with TestClient(fastapi_app) as check_client:
        ev = check_client.get(f"/api/events/{tight_event['id']}", headers=user_a).json()
        assert ev["seats_available"] == 1


def test_concurrent_cancellations_restore_seats_once(fastapi_app, attendee_headers, created_event):
    with TestClient(fastapi_app) as setup_client:
        booking = setup_client.post(
            f"/api/events/{created_event['id']}/book",
            json={"tickets": 5},
            headers=attendee_headers,
        ).json()

    def attempt_cancel(_):
        with TestClient(fastapi_app) as c:
            return c.post(
                f"/api/bookings/{booking['id']}/cancel",
                headers=attendee_headers,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(attempt_cancel, [1, 2]))

    assert statuses == [200, 409]
    with TestClient(fastapi_app) as check_client:
        ev = check_client.get(f"/api/events/{created_event['id']}", headers=attendee_headers).json()
        assert ev["seats_available"] == 20
