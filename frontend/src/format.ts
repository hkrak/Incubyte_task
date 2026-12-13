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
  const [whole, fraction = "00"] = price.split(".");
  const cents =
    (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))) * BigInt(tickets);
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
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
