"""Sandbox payment gateway order, drop/retry, and signed webhook endpoints."""

from uuid import UUID, uuid4

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import ValidationError
from sqlalchemy import select

from app.config import get_settings
from app.dependencies import CurrentUser, Database
from app.models import PaymentOrder
from app.schemas import (
    PaymentOrderInput,
    PaymentOrderOutput,
    WebhookCaptureInput,
    WebhookResponseOutput,
)
from app.services.payments import (
    create_or_reuse_payment_order,
    drop_payment_order,
    process_capture_webhook,
    verify_webhook_signature,
)

router = APIRouter(prefix="/api", tags=["Payments"])


@router.post("/holds/{hold_id}/payment-order", response_model=PaymentOrderOutput, status_code=201)
def create_payment_order(
    hold_id: UUID, data: PaymentOrderInput, db: Database, user: CurrentUser
) -> PaymentOrder:
    """Create or reuse an active sandbox payment order for a seat hold."""
    return create_or_reuse_payment_order(db, hold_id, user.id, data.provider)


@router.post("/payments/orders/{order_id}/drop", response_model=PaymentOrderOutput)
def drop_order(order_id: UUID, db: Database, user: CurrentUser) -> PaymentOrder:
    """Simulate a dropped UPI / cancelled gateway modal without releasing seats."""
    return drop_payment_order(db, order_id, user.id)


@router.post("/payments/orders/{order_id}/sandbox-complete", response_model=WebhookResponseOutput)
def sandbox_complete_order(
    order_id: UUID, db: Database, user: CurrentUser
) -> WebhookResponseOutput:
    """Capture the caller's sandbox payment order via the idempotent webhook handler."""
    order = db.scalar(
        select(PaymentOrder).where(PaymentOrder.id == order_id, PaymentOrder.user_id == user.id)
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Payment order not found")

    payload = WebhookCaptureInput(
        idempotency_key=f"sandbox_evt_{order.gateway_order_id}_{uuid4().hex[:8]}",
        event_type="payment.captured",
        gateway_order_id=order.gateway_order_id,
        gateway_payment_id=f"pay_sbx_{uuid4().hex[:12]}",
        amount_paise=order.amount_paise,
    )
    return process_capture_webhook(db, payload)


@router.post("/payments/webhooks/sandbox", response_model=WebhookResponseOutput)
async def payment_webhook(
    request: Request,
    db: Database,
    x_webhook_signature: str | None = Header(default=None),
) -> WebhookResponseOutput:
    """Handle HMAC-SHA256 signed payment.captured webhooks idempotently."""
    raw_body = await request.body()
    secret = get_settings().payment_webhook_secret
    if not verify_webhook_signature(raw_body, x_webhook_signature, secret):
        raise HTTPException(status_code=401, detail="Invalid webhook signature")

    try:
        payload = WebhookCaptureInput.model_validate_json(raw_body)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    return process_capture_webhook(db, payload)
