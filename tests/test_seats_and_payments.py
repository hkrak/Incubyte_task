"""Automated tests for seat races, hold timers, exact fee/GST math, webhooks, and QR scan."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import func, select, text

from app.config import get_settings
from app.models import Booking, PaymentOrder
from app.services.payments import sign_webhook_payload


def test_two_browser_seat_race_locks_once_and_rejects_second(
    fastapi_app, admin_headers, auth_headers, sample_event_payload
):
    with TestClient(fastapi_app) as setup_client:
        event = setup_client.post(
            "/api/events",
            json={**sample_event_payload, "event_code": "SEAT-RACE", "seats_available": 10},
            headers=admin_headers,
        ).json()

    user_a = auth_headers("seat-a@example.com")
    user_b = auth_headers("seat-b@example.com")

    def race_hold(headers):
        with TestClient(fastapi_app) as c:
            return c.post(
                f"/api/events/{event['id']}/holds",
                json={"seat_codes": ["A1", "A2"]},
                headers=headers,
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(race_hold, [user_a, user_b]))

    statuses = sorted(r.status_code for r in responses)
    assert statuses == [201, 409]
    loser = next(r for r in responses if r.status_code == 409)
    assert "Seat unavailable" in loser.json()["detail"]

    with TestClient(fastapi_app) as check_client:
        ev = check_client.get(f"/api/events/{event['id']}", headers=user_a).json()
        assert ev["seats_available"] == 8


def test_hold_timer_expiration_restores_seats_and_allows_second_user(
    client, db, auth_headers, created_event
):
    user_a = auth_headers("hold-a@example.com")
    user_b = auth_headers("hold-b@example.com")

    hold = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["A1", "A2"]},
        headers=user_a,
    )
    assert hold.status_code == 201
    hold_data = hold.json()
    hold_id = hold_data["id"]

    # Default reservation window is 2 minutes (120 seconds).
    ttl_seconds = (
        datetime.fromisoformat(hold_data["expires_at"]) - datetime.now(UTC)
    ).total_seconds()
    assert 110 <= ttl_seconds <= 125

    # Force hold expiration in DB.
    db.execute(
        text("UPDATE seat_holds SET expires_at = :past WHERE id = :id"),
        {"past": datetime.now(UTC) - timedelta(seconds=5), "id": hold_id},
    )
    db.commit()

    # User B checks seat map -> A1/A2 should be available again and inventory restored.
    seat_map = client.get(f"/api/events/{created_event['id']}/seats", headers=user_b)
    assert seat_map.status_code == 200
    data = seat_map.json()
    assert data["event"]["seats_available"] == 20
    a1 = next(s for s in data["seats"] if s["seat_code"] == "A1")
    assert a1["status"] == "available"

    # User B can now lock A1 cleanly.
    hold_b = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["A1"]},
        headers=user_b,
    )
    assert hold_b.status_code == 201


def test_exact_fee_gst_and_promo_paise_math(client, attendee_headers, created_event):
    # created_event ticket_price is 999.50; 2 tickets = 1999.00
    # EXPRESS10 = 199.90 discount; convenience fee = 50.00; GST (18% of 50) = 9.00
    # Total = 1999.00 - 199.90 + 50.00 + 9.00 = 1858.10 -> 185810 paise
    hold_res = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["A1", "A2"], "promo_code": "express10"},
        headers=attendee_headers,
    )
    assert hold_res.status_code == 201
    pricing = hold_res.json()["pricing"]
    assert Decimal(pricing["base_amount"]) == Decimal("1999.00")
    assert Decimal(pricing["discount_amount"]) == Decimal("199.90")
    assert Decimal(pricing["convenience_fee"]) == Decimal("50.00")
    assert Decimal(pricing["gst_amount"]) == Decimal("9.00")
    assert Decimal(pricing["total_amount"]) == Decimal("1858.10")
    assert pricing["amount_paise"] == 185810

    order_res = client.post(
        f"/api/holds/{hold_res.json()['id']}/payment-order",
        json={"provider": "razorpay_sandbox"},
        headers=attendee_headers,
    )
    assert order_res.status_code == 201
    assert order_res.json()["amount_paise"] == 185810

    # Invalid promo rejected cleanly without altering hold.
    bad_promo = client.post(
        f"/api/holds/{hold_res.json()['id']}/promo",
        json={"promo_code": "BADCODE"},
        headers=attendee_headers,
    )
    assert bad_promo.status_code == 422

    # FLAT100 promo & explicit hold release.
    flat = client.post(
        f"/api/holds/{hold_res.json()['id']}/promo",
        json={"promo_code": "FLAT100"},
        headers=attendee_headers,
    )
    assert flat.status_code == 200
    assert Decimal(flat.json()["pricing"]["discount_amount"]) == Decimal("100.00")

    released = client.delete(f"/api/holds/{hold_res.json()['id']}", headers=attendee_headers)
    assert released.status_code == 204


def test_dropped_payment_keeps_hold_locked_for_retry_and_capture(
    client, attendee_headers, created_event
):
    hold = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["B1"]},
        headers=attendee_headers,
    ).json()

    order = client.post(
        f"/api/holds/{hold['id']}/payment-order",
        json={"provider": "cashfree_sandbox"},
        headers=attendee_headers,
    ).json()

    dropped = client.post(
        f"/api/payments/orders/{order['id']}/drop",
        headers=attendee_headers,
    )
    assert dropped.status_code == 200
    assert dropped.json()["status"] == "dropped"

    # Hold remains active so user can retry immediately.
    hold_after = client.get(f"/api/holds/{hold['id']}", headers=attendee_headers).json()
    assert hold_after["status"] == "active"

    retry_order = client.post(
        f"/api/holds/{hold['id']}/payment-order",
        json={"provider": "cashfree_sandbox"},
        headers=attendee_headers,
    )
    assert retry_order.status_code == 201
    assert retry_order.json()["id"] == order["id"]

    completed = client.post(
        f"/api/payments/orders/{order['id']}/sandbox-complete",
        headers=attendee_headers,
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "captured"
    assert completed.json()["qr_token"].startswith("EP-")


def test_late_webhook_grace_buffer_and_auto_refund_on_claimed_seat(
    client, db, auth_headers, created_event
):
    user_a = auth_headers("late-a@example.com")
    user_b = auth_headers("late-b@example.com")
    secret = get_settings().payment_webhook_secret

    # Case 1: Hold expired 5 seconds ago (within 60s grace buffer) & seat still free -> captures!
    hold_1 = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["C1"]},
        headers=user_a,
    ).json()
    order_1 = client.post(
        f"/api/holds/{hold_1['id']}/payment-order",
        json={"provider": "razorpay_sandbox"},
        headers=user_a,
    ).json()
    db.execute(
        text("UPDATE seat_holds SET expires_at = :past WHERE id = :id"),
        {"past": datetime.now(UTC) - timedelta(seconds=5), "id": hold_1["id"]},
    )
    db.commit()

    raw_1 = (
        f'{{"idempotency_key":"evt_grace_1","event_type":"payment.captured",'
        f'"gateway_order_id":"{order_1["gateway_order_id"]}",'
        f'"gateway_payment_id":"pay_grace_1","amount_paise":{order_1["amount_paise"]}}}'
    ).encode()
    res_1 = client.post(
        "/api/payments/webhooks/sandbox",
        content=raw_1,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Signature": sign_webhook_payload(raw_1, secret),
        },
    )
    assert res_1.status_code == 200
    assert res_1.json()["status"] == "captured_in_grace"

    # Case 2: Hold expired and another user claimed C2 -> triggers automatic refund!
    hold_2 = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["C2"]},
        headers=user_a,
    ).json()
    order_2 = client.post(
        f"/api/holds/{hold_2['id']}/payment-order",
        json={"provider": "razorpay_sandbox"},
        headers=user_a,
    ).json()
    db.execute(
        text("UPDATE seat_holds SET expires_at = :past WHERE id = :id"),
        {"past": datetime.now(UTC) - timedelta(seconds=10), "id": hold_2["id"]},
    )
    db.commit()

    # User B claims C2 while hold_2 is expired.
    claim_b = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["C2"]},
        headers=user_b,
    )
    assert claim_b.status_code == 201

    raw_2 = (
        f'{{"idempotency_key":"evt_late_refund_2","event_type":"payment.captured",'
        f'"gateway_order_id":"{order_2["gateway_order_id"]}",'
        f'"gateway_payment_id":"pay_late_2","amount_paise":{order_2["amount_paise"]}}}'
    ).encode()
    res_2 = client.post(
        "/api/payments/webhooks/sandbox",
        content=raw_2,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Signature": sign_webhook_payload(raw_2, secret),
        },
    )
    assert res_2.status_code == 200
    assert res_2.json()["status"] == "auto_refunded"
    assert res_2.json()["refund_id"].startswith("rfnd_")

    db_order_2 = db.scalar(select(PaymentOrder).where(PaymentOrder.id == order_2["id"]))
    assert db_order_2.status == "refunded"


def test_duplicate_webhook_idempotency_creates_one_booking_and_one_notification(
    client, db, attendee_headers, created_event
):
    secret = get_settings().payment_webhook_secret
    hold = client.post(
        f"/api/events/{created_event['id']}/holds",
        json={"seat_codes": ["C3", "C4"]},
        headers=attendee_headers,
    ).json()
    order = client.post(
        f"/api/holds/{hold['id']}/payment-order",
        json={"provider": "razorpay_sandbox"},
        headers=attendee_headers,
    ).json()

    raw = (
        f'{{"idempotency_key":"evt_dup_001","event_type":"payment.captured",'
        f'"gateway_order_id":"{order["gateway_order_id"]}",'
        f'"gateway_payment_id":"pay_dup_001","amount_paise":{order["amount_paise"]}}}'
    ).encode()
    headers = {
        "Content-Type": "application/json",
        "X-Webhook-Signature": sign_webhook_payload(raw, secret),
    }

    bad_sig = client.post(
        "/api/payments/webhooks/sandbox",
        content=raw,
        headers={"Content-Type": "application/json", "X-Webhook-Signature": "wrong"},
    )
    assert bad_sig.status_code == 401

    first = client.post("/api/payments/webhooks/sandbox", content=raw, headers=headers)
    second = client.post("/api/payments/webhooks/sandbox", content=raw, headers=headers)

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["status"] == "captured"
    assert second.json()["status"] == "duplicate_ignored"
    assert first.json()["booking_id"] == second.json()["booking_id"]
    assert first.json()["qr_token"] == second.json()["qr_token"]
    assert second.json()["notification_count"] == 1
    assert db.scalar(select(func.count(Booking.id))) == 1


def test_qr_scanner_validates_once_then_flags_already_scanned(
    client, admin_headers, attendee_headers, created_event
):
    booking = client.post(
        f"/api/events/{created_event['id']}/book",
        json={"tickets": 2},
        headers=attendee_headers,
    ).json()
    qr = booking["qr_token"]
    assert qr

    first_scan = client.post("/api/bookings/scan", json={"qr_token": qr}, headers=admin_headers)
    assert first_scan.status_code == 200
    assert first_scan.json()["scan_status"] == "VALID"
    assert first_scan.json()["checked_in_at"] is not None

    second_scan = client.post("/api/bookings/scan", json={"qr_token": qr}, headers=admin_headers)
    assert second_scan.status_code == 200
    assert second_scan.json()["scan_status"] == "ALREADY_SCANNED"
