import type { PriceBreakdown } from "./types";

/** Convert decimal string to integer paise using BigInt. */
export function toPaise(value: string): bigint {
  const [whole, fraction = "00"] = value.split(".");
  return (
    BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2))
  );
}

/** Format integer paise as decimal string (`0.00`). */
export function fromPaise(paise: bigint): string {
  const sign = paise < 0n ? "-" : "";
  const abs = paise < 0n ? -paise : paise;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}

/** Format decimal string as INR without floating-point rounding. */
export function money(value: string): string {
  const [whole, fraction = "00"] = value.split(".");
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(BigInt(whole));
  return `${formatted}.${fraction.padEnd(2, "0")}`;
}

/** Exact ticket total in paise using BigInt arithmetic. */
export function ticketTotal(price: string, tickets: number): string {
  return fromPaise(toPaise(price) * BigInt(tickets));
}

/** Client-side BigInt paise mirror of server checkout fee, GST, and promo math. */
export function calculateCheckoutPreview(
  price: string,
  tickets: number,
  promoCode?: string | null,
): PriceBreakdown {
  if (tickets < 1) {
    return {
      tickets: 0,
      promo_code: null,
      base_amount: "0.00",
      discount_amount: "0.00",
      convenience_fee: "0.00",
      gst_amount: "0.00",
      total_amount: "0.00",
      amount_paise: 0,
    };
  }
  const unitPaise = toPaise(price);
  const basePaise = unitPaise * BigInt(tickets);
  const normalized = promoCode?.trim().toUpperCase() || null;

  let discountPaise = 0n;
  if (normalized === "EXPRESS10") {
    const tenPercent = (basePaise * 10n + 50n) / 100n;
    discountPaise = tenPercent < 50_000n ? tenPercent : 50_000n;
  } else if (normalized === "FLAT100" && basePaise >= 50_000n) {
    discountPaise = 10_000n;
  }
  if (discountPaise > basePaise) discountPaise = basePaise;

  const feePaise = unitPaise > 0n ? 2500n * BigInt(tickets) : 0n;
  // 18% GST rounded half-up to nearest paisa
  const gstPaise = (feePaise * 18n + 50n) / 100n;
  const totalPaise = basePaise - discountPaise + feePaise + gstPaise;

  return {
    tickets,
    promo_code: normalized,
    base_amount: fromPaise(basePaise),
    discount_amount: fromPaise(discountPaise),
    convenience_fee: fromPaise(feePaise),
    gst_amount: fromPaise(gstPaise),
    total_amount: fromPaise(totalPaise),
    amount_paise: Number(totalPaise),
  };
}

/** Format remaining seconds as MM:SS countdown. */
export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Format ISO timestamp in the user's local timezone. */
export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

/** Convert ISO timestamp into YYYY-MM-DDTHH:mm for datetime-local inputs. */
export function toLocalDateInput(value: string): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
