"""TDD specifications for event administration, permissions, and search filtering."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest


def test_admin_creates_event_and_normalizes_code(client, admin_headers, sample_event_payload):
    payload = {**sample_event_payload, "event_code": "  kata-202  "}
    res = client.post("/api/events", json=payload, headers=admin_headers)
    assert res.status_code == 201
    body = res.json()
    assert body["event_code"] == "KATA-202"
    assert body["category"] == "concert"
    assert body["seats_available"] == 20
    assert "id" in body


def test_duplicate_event_code_is_rejected_with_clear_error(
    client, admin_headers, created_event, sample_event_payload
):
    dup = client.post(
        "/api/events",
        json={**sample_event_payload, "event_code": created_event["event_code"].lower()},
        headers=admin_headers,
    )
    assert dup.status_code == 409
    assert "event code" in dup.json()["detail"].lower()


def test_event_mutation_requires_admin_and_valid_token(
    client, attendee_headers, created_event, sample_event_payload
):
    assert client.get("/api/events").status_code == 401
    assert client.post("/api/events", json=sample_event_payload).status_code == 401
    assert (
        client.post("/api/events", json=sample_event_payload, headers=attendee_headers).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/events/{created_event['id']}",
            json=sample_event_payload,
            headers=attendee_headers,
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/events/{created_event['id']}",
            headers=attendee_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/events/{created_event['id']}/add-seats",
            json={"seats": 5},
            headers=attendee_headers,
        ).status_code
        == 403
    )


def test_upcoming_list_excludes_past_events(
    client, admin_headers, attendee_headers, sample_event_payload
):
    past = {
        **sample_event_payload,
        "event_code": "PAST-01",
        "starts_at": (datetime.now(UTC) - timedelta(hours=2)).isoformat(),
    }
    future = {**sample_event_payload, "event_code": "NEXT-01"}
    assert client.post("/api/events", json=past, headers=admin_headers).status_code == 201
    assert client.post("/api/events", json=future, headers=admin_headers).status_code == 201

    res = client.get("/api/events", headers=attendee_headers)
    assert res.status_code == 200
    codes = [e["event_code"] for e in res.json()]
    assert codes == ["NEXT-01"]


def test_search_filters_by_name_venue_category_date_and_price(
    client, admin_headers, attendee_headers, sample_event_payload
):
    now = datetime.now(UTC)
    events = [
        {
            **sample_event_payload,
            "event_code": "EV-1",
            "name": "100% Acoustic Night",
            "venue": "Grand Theatre",
            "category": "concert",
            "starts_at": (now + timedelta(days=3)).isoformat(),
            "ticket_price": "500.00",
        },
        {
            **sample_event_payload,
            "event_code": "EV-2",
            "name": "Cloud Summit",
            "venue": "Tech Park",
            "category": "conference",
            "starts_at": (now + timedelta(days=10)).isoformat(),
            "ticket_price": "2000.00",
        },
    ]
    for ev in events:
        assert client.post("/api/events", json=ev, headers=admin_headers).status_code == 201

    by_literal_percent = client.get(
        "/api/events/search", params={"name": "100%"}, headers=attendee_headers
    )
    assert [e["event_code"] for e in by_literal_percent.json()] == ["EV-1"]

    by_no_wildcard = client.get(
        "/api/events/search", params={"name": "%"}, headers=attendee_headers
    )
    assert [e["event_code"] for e in by_no_wildcard.json()] == ["EV-1"]

    by_combo = client.get(
        "/api/events/search",
        params={
            "venue": "park",
            "category": "conference",
            "min_price": "1500.00",
            "max_price": "2000.00",
            "date_from": (now + timedelta(days=9)).isoformat(),
            "date_to": (now + timedelta(days=11)).isoformat(),
        },
        headers=attendee_headers,
    )
    assert [e["event_code"] for e in by_combo.json()] == ["EV-2"]


def test_search_rejects_inverted_date_or_price_ranges(client, attendee_headers):
    now = datetime.now(UTC)
    bad_dates = client.get(
        "/api/events/search",
        params={
            "date_from": (now + timedelta(days=5)).isoformat(),
            "date_to": (now + timedelta(days=2)).isoformat(),
        },
        headers=attendee_headers,
    )
    bad_prices = client.get(
        "/api/events/search",
        params={"min_price": "500.00", "max_price": "100.00"},
        headers=attendee_headers,
    )
    assert bad_dates.status_code == 422
    assert bad_prices.status_code == 422


def test_admin_updates_adds_seats_and_deletes_unbooked_event(
    client, admin_headers, created_event, sample_event_payload
):
    other = client.post(
        "/api/events",
        json={**sample_event_payload, "event_code": "OTHER-1"},
        headers=admin_headers,
    ).json()

    dup_update = client.put(
        f"/api/events/{created_event['id']}",
        json={**sample_event_payload, "event_code": other["event_code"]},
        headers=admin_headers,
    )
    assert dup_update.status_code == 409

    updated = client.put(
        f"/api/events/{created_event['id']}",
        json={**sample_event_payload, "name": "Renamed Symphony", "ticket_price": "1500.00"},
        headers=admin_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Renamed Symphony"

    added = client.post(
        f"/api/events/{created_event['id']}/add-seats",
        json={"seats": 30},
        headers=admin_headers,
    )
    assert added.status_code == 200
    assert added.json()["seats_available"] == 50

    deleted = client.delete(f"/api/events/{created_event['id']}", headers=admin_headers)
    assert deleted.status_code == 204
    assert (
        client.get(f"/api/events/{created_event['id']}", headers=admin_headers).status_code == 404
    )


@pytest.mark.parametrize("bad_seats", [0, -5, 1.5, True, "10", None])
def test_add_seats_rejects_invalid_values(client, admin_headers, created_event, bad_seats):
    res = client.post(
        f"/api/events/{created_event['id']}/add-seats",
        json={"seats": bad_seats},
        headers=admin_headers,
    )
    assert res.status_code == 422


def test_missing_event_returns_404(client, admin_headers, sample_event_payload):
    missing_id = uuid4()
    assert client.get(f"/api/events/{missing_id}", headers=admin_headers).status_code == 404
    assert (
        client.put(
            f"/api/events/{missing_id}", json=sample_event_payload, headers=admin_headers
        ).status_code
        == 404
    )
    assert client.delete(f"/api/events/{missing_id}", headers=admin_headers).status_code == 404
