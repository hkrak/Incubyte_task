export const categories = [
  "concert",
  "conference",
  "sports",
  "theatre",
] as const;
export type Category = (typeof categories)[number];

export interface User {
  id: string;
  name: string;
  email: string;
  phone_number?: string | null;
  email_verified?: boolean;
  phone_verified?: boolean;
  is_admin: boolean;
  is_owner?: boolean;
  organization_name?: string | null;
}

export interface OtpSendResponse {
  channel: "email" | "phone";
  target: string;
  expires_in_seconds: number;
  sandbox_otp: string;
}

export interface OtpVerifyResponse {
  verified: boolean;
  channel: "email" | "phone";
  target: string;
  verification_token: string;
}

export interface Event {
  id: string;
  event_code: string;
  name: string;
  venue: string;
  category: Category;
  starts_at: string;
  ticket_price: string;
  seats_available: number;
  owner_id?: string | null;
}

export interface EventInput {
  event_code: string;
  name: string;
  venue: string;
  category: Category;
  starts_at: string;
  ticket_price: string;
  seats_available: number;
}

export interface Booking {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  base_amount?: string;
  discount_amount?: string;
  convenience_fee?: string;
  gst_amount?: string;
  total_price: string;
  seat_codes?: string[];
  qr_token?: string | null;
  checked_in_at?: string | null;
  booked_at: string;
  status: "confirmed" | "cancelled";
  event: Event;
}

export interface SeatItem {
  seat_code: string;
  row: string;
  number: number;
  status: "available" | "held" | "held_by_me" | "confirmed";
}

export interface PriceBreakdown {
  tickets: number;
  promo_code: string | null;
  base_amount: string;
  discount_amount: string;
  convenience_fee: string;
  gst_amount: string;
  total_amount: string;
  amount_paise: number;
}

export interface SeatHold {
  id: string;
  event_id: string;
  seat_codes: string[];
  promo_code: string | null;
  status: "active" | "expired" | "confirmed" | "released";
  expires_at: string;
  pricing: PriceBreakdown;
  event: Event;
}

export interface SeatMapResponse {
  event: Event;
  seats: SeatItem[];
  active_hold: SeatHold | null;
}

export interface PaymentOrder {
  id: string;
  hold_id: string;
  event_id: string;
  provider: string;
  gateway_order_id: string;
  gateway_payment_id: string | null;
  amount_paise: number;
  currency: string;
  promo_code: string | null;
  base_amount: string;
  discount_amount: string;
  convenience_fee: string;
  gst_amount: string;
  total_amount: string;
  status: "created" | "dropped" | "captured" | "refunded" | "failed";
  refund_id: string | null;
  booking_id: string | null;
}

export interface WebhookResponse {
  status:
    "captured" | "captured_in_grace" | "auto_refunded" | "duplicate_ignored";
  booking_id: string | null;
  qr_token: string | null;
  refund_id: string | null;
  notification_count: number;
}

export interface ScanResult {
  scan_status: "VALID" | "ALREADY_SCANNED" | "CANCELLED";
  booking_id: string;
  event_name: string;
  attendee_name: string;
  tickets: number;
  seat_codes: string[];
  checked_in_at: string | null;
}
