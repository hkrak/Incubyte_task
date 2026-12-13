"""Regression tests for health probe, deleted-user tokens, and boundary guards."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import text


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_token_for_deleted_user_is_rejected(client, attendee_headers, db):
    db.execute(text("DELETE FROM users WHERE email = 'attendee@example.com'"))
    db.commit()
    assert client.get("/api/auth/me", headers=attendee_headers).status_code == 401


def test_add_seats_prevents_int32_overflow(client, admin_headers, created_event, db):
    db.execute(
        text("UPDATE events SET seats_available = 2147483640 WHERE id = :id"),
        {"id": created_event["id"]},
    )
    db.commit()
    res = client.post(
        f"/api/events/{created_event['id']}/add-seats",
        json={"seats": 100},
        headers=admin_headers,
    )
    assert res.status_code == 409


def test_booking_pagination_preserves_user_isolation(
    client, auth_headers, created_event, admin_headers, sample_event_payload
):
    alice = auth_headers("alice@example.com")
    bob = auth_headers("bob@example.com")
    second_event = client.post(
        "/api/events",
        json={
            **sample_event_payload,
            "event_code": "KATA-102",
            "starts_at": (datetime.now(UTC) + timedelta(days=8)).isoformat(),
        },
        headers=admin_headers,
    ).json()

    client.post(f"/api/events/{created_event['id']}/book", json={"tickets": 1}, headers=alice)
    client.post(f"/api/events/{second_event['id']}/book", json={"tickets": 2}, headers=alice)
    client.post(f"/api/events/{created_event['id']}/book", json={"tickets": 1}, headers=bob)

    page_1 = client.get("/api/bookings/me?limit=1&offset=0", headers=alice).json()
    page_2 = client.get("/api/bookings/me?limit=1&offset=1", headers=alice).json()
    assert len(page_1) == 1 and len(page_2) == 1
    assert page_1[0]["id"] != page_2[0]["id"]
    assert all(b["user_id"] == page_1[0]["user_id"] for b in page_1 + page_2)
