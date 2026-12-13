"""Exact Decimal pricing, promo discount, convenience fee, and GST calculation."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException

CONVENIENCE_FEE_PER_TICKET = Decimal("25.00")
GST_RATE = Decimal("0.18")
TWO_PLACES = Decimal("0.01")


@dataclass(frozen=True)
class PriceBreakdown:
    """Server-authoritative checkout breakdown with exact integer paise total."""

    tickets: int
    promo_code: str | None
    base_amount: Decimal
    discount_amount: Decimal
    convenience_fee: Decimal
    gst_amount: Decimal
    total_amount: Decimal
    amount_paise: int


def normalize_promo_code(code: str | None) -> str | None:
    """Trim and uppercase optional promo code."""
    if code is None:
        return None
    cleaned = code.strip().upper()
    return cleaned or None


def calculate_checkout_quote(
    ticket_price: Decimal,
    tickets: int,
    promo_code: str | None = None,
) -> PriceBreakdown:
    """Compute base price, promo discount, convenience fee, 18% GST, and paise total."""
    if tickets < 1:
        raise HTTPException(status_code=422, detail="At least 1 ticket is required")

    base_amount = (ticket_price * tickets).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    normalized = normalize_promo_code(promo_code)
    discount_amount = Decimal("0.00")

    if normalized is not None:
        if normalized == "EXPRESS10":
            raw_discount = (base_amount * Decimal("0.10")).quantize(
                TWO_PLACES, rounding=ROUND_HALF_UP
            )
            discount_amount = min(raw_discount, Decimal("500.00"), base_amount)
        elif normalized == "FLAT100":
            if base_amount < Decimal("500.00"):
                raise HTTPException(
                    status_code=422,
                    detail="FLAT100 requires a base order of at least ₹500.00",
                )
            discount_amount = min(Decimal("100.00"), base_amount)
        else:
            raise HTTPException(status_code=422, detail=f"Invalid promo code: {normalized}")

    convenience_fee = (
        (CONVENIENCE_FEE_PER_TICKET * tickets).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        if ticket_price > Decimal("0.00")
        else Decimal("0.00")
    )
    gst_amount = (convenience_fee * GST_RATE).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_amount = (base_amount - discount_amount + convenience_fee + gst_amount).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    amount_paise = int((total_amount * 100).to_integral_value())

    return PriceBreakdown(
        tickets=tickets,
        promo_code=normalized,
        base_amount=base_amount,
        discount_amount=discount_amount,
        convenience_fee=convenience_fee,
        gst_amount=gst_amount,
        total_amount=total_amount,
        amount_paise=amount_paise,
    )
