import { useEffect, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { request } from "../api";
import { CategoryBadge, EventMeta, FormError, Modal } from "../components";
import { formatCountdown, money } from "../format";
import { useSession } from "../session";
import type { PaymentOrder, SeatHold, WebhookResponse } from "../types";

const HOLD_STORAGE_PREFIX = "eventpulse.active_hold.";

function readSavedHoldId(eventId: string): string | null {
  try {
    return typeof window.localStorage?.getItem === "function"
      ? window.localStorage.getItem(`${HOLD_STORAGE_PREFIX}${eventId}`)
      : null;
  } catch {
    return null;
  }
}

function clearSavedHoldId(eventId: string): void {
  try {
    if (typeof window.localStorage?.removeItem === "function") {
      window.localStorage.removeItem(`${HOLD_STORAGE_PREFIX}${eventId}`);
    }
  } catch {
    // Ignore storage errors.
  }
}

/** Material Design 3 order review and sandbox payment gateway flow. */
export default function PaymentPage() {
  const { eventId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token } = useSession();
  const queryClient = useQueryClient();

  const holdId = searchParams.get("hold") || readSavedHoldId(eventId) || "";

  const [provider, setProvider] = useState<
    "razorpay_sandbox" | "cashfree_sandbox"
  >("razorpay_sandbox");
  const [activeOrder, setActiveOrder] = useState<PaymentOrder | null>(null);
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [dropNotice, setDropNotice] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const holdQuery = useQuery({
    queryKey: ["hold", holdId],
    queryFn: ({ signal }) =>
      request<SeatHold>(`/holds/${holdId}`, token, { signal }),
    enabled: Boolean(holdId),
    retry: false,
  });

  const hold = holdQuery.data;

  useEffect(() => {
    if (!hold || hold.status !== "active") return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (new Date(hold.expires_at).getTime() <= current) {
        setGatewayOpen(false);
        clearSavedHoldId(eventId);
        void queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] });
        void queryClient.invalidateQueries({ queryKey: ["hold", holdId] });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hold, eventId, holdId, queryClient]);

  const remainingSeconds =
    hold && hold.status === "active"
      ? Math.max(
          0,
          Math.floor((new Date(hold.expires_at).getTime() - nowMs) / 1000),
        )
      : 0;
  const expired =
    hold?.status === "expired" ||
    (hold?.status === "active" && remainingSeconds === 0);

  const createOrderMutation = useMutation({
    mutationFn: () =>
      request<PaymentOrder>(`/holds/${holdId}/payment-order`, token, {
        method: "POST",
        body: JSON.stringify({ provider }),
      }),
    onSuccess: (order) => {
      setActiveOrder(order);
      setDropNotice("");
      setGatewayOpen(true);
    },
  });

  const dropOrderMutation = useMutation({
    mutationFn: (orderId: string) =>
      request<PaymentOrder>(`/payments/orders/${orderId}/drop`, token, {
        method: "POST",
      }),
    onSuccess: (dropped) => {
      setActiveOrder(dropped);
      setGatewayOpen(false);
      setDropNotice(
        "Payment dropped or cancelled midway. Your seats remain locked — click Retry Payment to continue.",
      );
    },
  });

  const completeOrderMutation = useMutation({
    mutationFn: (orderId: string) =>
      request<WebhookResponse>(
        `/payments/orders/${orderId}/sandbox-complete`,
        token,
        { method: "POST" },
      ),
    onSuccess: async (res) => {
      setGatewayOpen(false);
      clearSavedHoldId(eventId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["bookings"] }),
        queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] }),
      ]);
      if (res.status === "auto_refunded") {
        setDropNotice(
          `Hold expired before capture. Automatic refund initiated (${res.refund_id}).`,
        );
      } else {
        navigate("/bookings", {
          state: {
            notice: "Payment captured! Your QR E-Ticket is ready below.",
          },
        });
      }
    },
  });

  const releaseHoldMutation = useMutation({
    mutationFn: () => request(`/holds/${holdId}`, token, { method: "DELETE" }),
    onSuccess: async () => {
      clearSavedHoldId(eventId);
      await queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] });
      navigate(`/events/${eventId}/checkout`);
    },
  });

  if (!holdId) {
    return (
      <div className="w-full px-4 py-10 sm:px-6 lg:px-10">
        <div className="rounded-[28px] border border-[#E2E8F0] bg-white p-8 text-center shadow-xs">
          <h1 className="text-xl font-bold text-[#0F172A]">
            No active seat selection
          </h1>
          <p className="mt-2 text-sm text-[#475569]">
            Select your seats first to proceed to payment.
          </p>
          <Link to={`/events/${eventId}/checkout`} className="btn-primary mt-5">
            Select seats
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-4 py-6 pb-20 sm:px-6 lg:px-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/events/${eventId}/checkout?hold=${holdId}`}
          className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold text-[#2563EB] transition hover:bg-[#EFF6FF]"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Seat Selection
        </Link>

        {hold && hold.status === "active" && !expired && (
          <div
            role="timer"
            className="inline-flex items-center gap-2 rounded-full border border-[#FDE68A] bg-[#FEF3C7] px-4 py-1.5 text-xs font-semibold text-[#92400E]"
          >
            <Clock size={14} aria-hidden="true" />
            Hold Expires: {formatCountdown(remainingSeconds)}
          </div>
        )}
      </div>

      {holdQuery.isPending && (
        <p
          role="status"
          className="rounded-[28px] border border-[#E2E8F0] bg-white py-12 text-center text-sm font-medium text-[#475569]"
        >
          Loading payment summary…
        </p>
      )}
      <FormError error={holdQuery.error} />

      {expired && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] p-5 text-sm font-medium text-[#92400E]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle size={18} aria-hidden="true" />
            Your 2-minute seat reservation expired (00:00). Please re-select
            your seats.
          </span>
          <Link to={`/events/${eventId}/checkout`} className="btn-primary">
            Re-select seats
          </Link>
        </div>
      )}

      {dropNotice && (
        <div
          role="status"
          className="mb-6 rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] px-5 py-4 text-sm font-medium text-[#92400E]"
        >
          {dropNotice}
        </div>
      )}

      {hold && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-[28px] border border-[#E2E8F0] bg-white p-6 shadow-xs lg:col-span-7">
            <h1 className="text-2xl font-bold text-[#0F172A]">
              Payment Gateway (Sandbox)
            </h1>
            <p className="mt-1 text-sm text-[#475569]">
              Choose a test payment gateway to simulate UPI, card capture, or
              dropped-payment retry.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    id: "razorpay_sandbox",
                    title: "Razorpay Sandbox",
                    sub: "Test UPI, Cards & NetBanking",
                    icon: Smartphone,
                  },
                  {
                    id: "cashfree_sandbox",
                    title: "Cashfree Sandbox",
                    sub: "Test Instant Capture & Webhooks",
                    icon: CreditCard,
                  },
                ] as const
              ).map(({ id, title, sub, icon: Icon }) => {
                const selected = provider === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setProvider(id)}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-4 text-left transition ${
                      selected
                        ? "border-[#2563EB] bg-[#EFF6FF] ring-1 ring-[#2563EB]"
                        : "border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100"
                    }`}
                  >
                    <span
                      className={`inline-flex size-10 items-center justify-center rounded-xl ${
                        selected
                          ? "bg-[#2563EB] text-white"
                          : "bg-[#DBEAFE] text-[#1E3A8A]"
                      }`}
                    >
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">
                        {title}
                      </div>
                      <div className="text-xs text-[#475569]">{sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CategoryBadge category={hold.event.category} />
                <span className="font-mono text-xs font-semibold text-[#1D4ED8]">
                  Seats: {hold.seat_codes.join(", ")}
                </span>
              </div>
              <h2 className="mt-2.5 text-lg font-bold text-[#0F172A]">
                {hold.event.name}
              </h2>
              <div className="mt-2">
                <EventMeta event={hold.event} />
              </div>
            </div>
          </section>

          <aside className="flex flex-col justify-between gap-5 rounded-[28px] border border-[#E2E8F0] bg-white p-6 shadow-xs lg:col-span-5">
            <div>
              <h2 className="text-lg font-bold text-[#0F172A]">
                Final Fare Breakdown
              </h2>
              <div className="mt-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm">
                <div className="flex justify-between text-[#475569]">
                  <span>Base Price ({hold.pricing.tickets} tickets)</span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(hold.pricing.base_amount)}
                  </span>
                </div>
                {Number(hold.pricing.discount_amount) > 0 && (
                  <div className="mt-2 flex justify-between text-[#059669]">
                    <span>Promo ({hold.pricing.promo_code})</span>
                    <span className="tabular-price font-semibold">
                      -{money(hold.pricing.discount_amount)}
                    </span>
                  </div>
                )}
                <div className="mt-2 flex justify-between text-[#475569]">
                  <span>Convenience Fee</span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(hold.pricing.convenience_fee)}
                  </span>
                </div>
                <div className="mt-2 flex justify-between text-[#475569]">
                  <span>GST (18%)</span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(hold.pricing.gst_amount)}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[#E2E8F0] pt-3">
                  <span className="font-semibold text-[#0F172A]">
                    Payable Amount
                  </span>
                  <strong className="tabular-price text-2xl font-bold text-[#EA580C]">
                    {money(hold.pricing.total_amount)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 scroll-mb-24">
              <FormError error={createOrderMutation.error} />
              <FormError error={completeOrderMutation.error} />
              <FormError error={dropOrderMutation.error} />

              <button
                type="button"
                disabled={expired || createOrderMutation.isPending}
                onClick={() => createOrderMutation.mutate()}
                className="btn-primary w-full"
              >
                <ShieldCheck size={17} aria-hidden="true" />
                {createOrderMutation.isPending
                  ? "Opening Gateway…"
                  : activeOrder?.status === "dropped"
                    ? "Retry Payment"
                    : "Proceed to Pay"}
              </button>
              {!expired && hold.status === "active" && (
                <button
                  type="button"
                  disabled={releaseHoldMutation.isPending}
                  onClick={() => releaseHoldMutation.mutate()}
                  className="btn-secondary w-full"
                >
                  {releaseHoldMutation.isPending
                    ? "Releasing…"
                    : "Cancel & Release Seats"}
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Sandbox Gateway Checkout Modal */}
      {gatewayOpen && activeOrder && (
        <Modal
          title={`${provider === "razorpay_sandbox" ? "Razorpay" : "Cashfree"} Sandbox Gateway`}
          onClose={() => dropOrderMutation.mutate(activeOrder.id)}
          busy={completeOrderMutation.isPending || dropOrderMutation.isPending}
        >
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm">
            <div className="flex justify-between text-xs text-[#475569]">
              <span>Order ID</span>
              <span className="font-mono font-semibold text-[#2563EB]">
                {activeOrder.gateway_order_id}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="font-semibold text-[#0F172A]">
                Gateway Amount
              </span>
              <strong className="tabular-price text-2xl font-bold text-[#EA580C]">
                {money(activeOrder.total_amount)}
              </strong>
            </div>
            <div className="mt-1 text-right text-[11px] font-medium text-[#64748B]">
              {activeOrder.amount_paise} paise · {activeOrder.currency}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              disabled={
                completeOrderMutation.isPending || dropOrderMutation.isPending
              }
              onClick={() => completeOrderMutation.mutate(activeOrder.id)}
              className="btn-primary w-full"
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              {completeOrderMutation.isPending
                ? "Capturing Payment…"
                : "Simulate Payment Success"}
            </button>
            <button
              type="button"
              disabled={
                completeOrderMutation.isPending || dropOrderMutation.isPending
              }
              onClick={() => dropOrderMutation.mutate(activeOrder.id)}
              className="btn-secondary w-full"
            >
              {dropOrderMutation.isPending
                ? "Cancelling…"
                : "Drop UPI / Cancel Payment"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
