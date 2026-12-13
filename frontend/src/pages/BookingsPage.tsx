import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  Compass,
  Download,
  Printer,
  Ticket,
  User as UserIcon,
  WifiOff,
} from "lucide-react";
import { ApiError, request } from "../api";
import {
  CategoryBadge,
  CategoryIcon,
  EmptyState,
  EventMeta,
  FormError,
  Modal,
  Pagination,
  TicketQrCode,
  useNow,
} from "../components";
import { formatDateTime, money } from "../format";
import { useSession } from "../session";
import type { Booking } from "../types";

const PAGE_SIZE = 12;
const OFFLINE_CACHE_PREFIX = "eventpulse.offline.bookings.";

type StatusFilter = "all" | "confirmed" | "cancelled";

function readCachedBookings(userId: string | undefined): Booking[] {
  if (!userId) return [];
  try {
    if (typeof window.localStorage?.getItem !== "function") return [];
    const raw = window.localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as Booking[]) : [];
  } catch {
    return [];
  }
}

function writeCachedBookings(
  userId: string | undefined,
  rows: Booking[],
): void {
  if (!userId) return;
  try {
    if (typeof window.localStorage?.setItem !== "function") return;
    window.localStorage.setItem(
      `${OFFLINE_CACHE_PREFIX}${userId}`,
      JSON.stringify(rows),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

function downloadOfflinePass(booking: Booking, attendeeName: string): void {
  const qr = booking.qr_token ?? booking.id;
  const seats = booking.seat_codes?.length
    ? booking.seat_codes.join(", ")
    : `${booking.tickets} General Quota`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>E-Ticket ${qr}</title></head><body style="font-family:system-ui,-apple-system,sans-serif;padding:32px;background:#F8FAFC;color:#0F172A"><div style="max-width:560px;margin:auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:28px;padding:28px;box-shadow:0 12px 32px rgba(15,23,42,0.08)"><div style="display:inline-block;background:#DBEAFE;color:#1E3A8A;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:700;margin-bottom:12px">EVENTPULSE EXPRESS · E-TICKET</div><h1 style="margin:0 0 8px;color:#0F172A;font-size:22px">${booking.event.name}</h1><p style="margin:0 0 18px;font-family:monospace;font-weight:700;color:#2563EB">QR Token: ${qr}</p><div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:16px;padding:16px;line-height:1.6"><p style="margin:4px 0"><strong>Venue:</strong> ${booking.event.venue}</p><p style="margin:4px 0"><strong>Starts:</strong> ${formatDateTime(booking.event.starts_at)}</p><p style="margin:4px 0"><strong>Attendee:</strong> ${attendeeName}</p><p style="margin:4px 0"><strong>Seats:</strong> ${seats}</p><p style="margin:4px 0"><strong>Total Paid:</strong> ${money(booking.total_price)}</p><p style="margin:4px 0"><strong>Status:</strong> ${booking.status.toUpperCase()}</p></div></div></body></html>`;
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `eventpulse-ticket-${qr}.html`;
  link.click();
  URL.revokeObjectURL(url);
}

/** User reservations page with Material Design 3 wallet pass layout and offline QR cache. */
export default function BookingsPage() {
  const { user, token } = useSession();
  const location = useLocation();
  const queryClient = useQueryClient();
  const now = useNow();
  const [offset, setOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [pendingCancel, setPendingCancel] = useState<Booking | null>(null);
  const [notice, setNotice] = useState(
    () => (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const bookingsQuery = useQuery({
    queryKey: ["bookings", offset],
    queryFn: ({ signal }) =>
      request<Booking[]>(
        `/bookings/me?limit=${PAGE_SIZE}&offset=${offset}`,
        token,
        { signal },
      ),
  });

  useEffect(() => {
    if (bookingsQuery.data && offset === 0) {
      writeCachedBookings(user?.id, bookingsQuery.data);
    }
  }, [bookingsQuery.data, offset, user?.id]);

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      request<Booking>(`/bookings/${id}/cancel`, token, { method: "POST" }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bookings"] }),
        queryClient.invalidateQueries({ queryKey: ["events"] }),
      ]);
      setPendingCancel(null);
      setNotice("Booking cancelled and seats returned to the event.");
    },
  });

  const networkOffline =
    !isOnline ||
    (bookingsQuery.error instanceof ApiError &&
      bookingsQuery.error.status === 0);

  const cachedFallback = useMemo(
    () => (networkOffline ? readCachedBookings(user?.id) : []),
    [networkOffline, user?.id],
  );

  const allBookings = useMemo(() => {
    if (bookingsQuery.data) return bookingsQuery.data;
    if (networkOffline) return cachedFallback;
    return [];
  }, [bookingsQuery.data, networkOffline, cachedFallback]);

  const confirmedCount = useMemo(
    () => allBookings.filter((b) => b.status === "confirmed").length,
    [allBookings],
  );
  const cancelledCount = useMemo(
    () => allBookings.filter((b) => b.status === "cancelled").length,
    [allBookings],
  );

  const visibleBookings = useMemo(() => {
    if (statusFilter === "all") return allBookings;
    return allBookings.filter((b) => b.status === statusFilter);
  }, [allBookings, statusFilter]);

  return (
    <div className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 lg:px-10">
      {/* M3 Ocean Gradient Wallet Header */}
      <section className="rounded-[28px] bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#0F766E] p-6 text-white shadow-md sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#99F6E4]/20 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-[#99F6E4] uppercase ring-1 ring-[#99F6E4]/30">
              <Ticket size={12} aria-hidden="true" />
              E-Ticket Wallet
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">
              My bookings
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              View your digital QR e-tickets offline or online, download passes,
              or cancel before the event starts.
            </p>
          </div>
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#1E3A8A] shadow-xs transition hover:bg-[#EFF6FF]"
            to="/"
          >
            <Compass size={16} aria-hidden="true" />
            Browse events
          </Link>
        </div>
      </section>

      {networkOffline && cachedFallback.length > 0 && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] px-4 py-3 text-sm font-medium text-[#92400E]"
        >
          <WifiOff size={18} aria-hidden="true" />
          Offline Mode — Showing locally cached E-Tickets and QR passes.
        </div>
      )}

      {/* M3 Filter Chip Bar */}
      {allBookings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "all", label: `All (${allBookings.length})` },
                { id: "confirmed", label: `Confirmed (${confirmedCount})` },
                { id: "cancelled", label: `Cancelled (${cancelledCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  statusFilter === tab.id
                    ? "bg-[#2563EB] text-white shadow-xs"
                    : "border border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <CalendarCheck
              size={14}
              className="text-[#0D9488]"
              aria-hidden="true"
            />
            Free pre-event cancellation
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <BadgeCheck
              size={18}
              className="text-emerald-700"
              aria-hidden="true"
            />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {bookingsQuery.isPending && !networkOffline && (
        <p
          role="status"
          className="rounded-[24px] border border-[#E2E8F0] bg-white py-12 text-center text-sm font-medium text-[#475569]"
        >
          Loading your bookings…
        </p>
      )}
      {!networkOffline && <FormError error={bookingsQuery.error} />}

      {!bookingsQuery.isPending &&
        !bookingsQuery.error &&
        allBookings.length === 0 && (
          <EmptyState title="No bookings yet">
            <p>
              Book tickets from the upcoming events page and they will appear
              here.
            </p>
            <Link to="/" className="btn-primary">
              Explore events
            </Link>
          </EmptyState>
        )}

      {allBookings.length > 0 && visibleBookings.length === 0 && (
        <EmptyState title={`No ${statusFilter} bookings`}>
          <p>Switch filter tabs to view your other reservations.</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setStatusFilter("all")}
          >
            Show all bookings
          </button>
        </EmptyState>
      )}

      {/* M3 E-Ticket Pass Cards */}
      <div className="flex flex-col gap-5">
        {visibleBookings.map((booking) => {
          const started = new Date(booking.event.starts_at).getTime() <= now;
          const canCancel =
            booking.status === "confirmed" && !started && !networkOffline;
          const isConfirmed = booking.status === "confirmed";
          const qrValue = booking.qr_token ?? booking.id;

          return (
            <article
              key={booking.id}
              className="overflow-hidden rounded-[28px] border border-[#E2E8F0] bg-white shadow-xs transition hover:border-[#93C5FD] hover:shadow-md"
            >
              {/* M3 E-Ticket Header Strip */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs font-semibold ${
                  isConfirmed
                    ? "bg-gradient-to-r from-[#0F172A] via-[#1E3A8A] to-[#0F766E] text-white"
                    : "bg-[#E2E8F0] text-[#475569]"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Ticket size={14} aria-hidden="true" />
                  <span className="tracking-wider uppercase">E-Ticket</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                      isConfirmed
                        ? "bg-white/15 text-white"
                        : "bg-white text-[#0F172A]"
                    }`}
                  >
                    Ref {booking.id.slice(0, 8)}
                  </span>
                  {booking.qr_token && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                        isConfirmed
                          ? "bg-[#DBEAFE] text-[#1E3A8A]"
                          : "bg-white text-[#0F172A]"
                      }`}
                    >
                      QR {booking.qr_token}
                    </span>
                  )}
                </div>
                <span
                  className={`rounded-full px-3 py-0.5 text-[11px] font-bold capitalize ${
                    isConfirmed
                      ? "bg-[#CCFBF1] text-[#115E59]"
                      : "bg-[#FEE2E2] text-[#991B1B]"
                  }`}
                >
                  {booking.status}
                </span>
              </div>

              <div className="flex flex-col lg:flex-row">
                {/* Main Ticket Body */}
                <div className="min-w-0 flex-1 bg-white p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CategoryBadge category={booking.event.category} />
                    <span className="text-xs font-medium text-[#475569]">
                      Booked {formatDateTime(booking.booked_at)}
                    </span>
                  </div>

                  {/* M3 Route/Timeline Connector inside E-Ticket */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-[#F1F5F9] px-4 py-2.5">
                    <span className="font-mono text-xs font-bold text-[#1E3A8A]">
                      {booking.event.event_code}
                    </span>
                    <span className="flex flex-1 items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#2563EB]" />
                      <span className="h-px flex-1 border-b border-dashed border-[#CBD5E1]" />
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-[#2563EB] ring-1 ring-[#E2E8F0]">
                        <CategoryIcon
                          category={booking.event.category}
                          size={12}
                        />
                      </span>
                      <span className="h-px flex-1 border-b border-dashed border-[#CBD5E1]" />
                      <ArrowRight
                        size={13}
                        className="text-[#0D9488]"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {formatDateTime(booking.event.starts_at)}
                    </span>
                  </div>

                  <h2 className="mt-4 text-xl font-bold tracking-tight text-[#0F172A]">
                    {booking.event.name}
                  </h2>

                  <div className="mt-2.5">
                    <EventMeta event={booking.event} />
                  </div>

                  {/* Ticket Holder & Quota Details Row */}
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs sm:grid-cols-4">
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                        Attendee
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-semibold text-[#0F172A]">
                        <UserIcon
                          size={12}
                          className="text-[#2563EB]"
                          aria-hidden="true"
                        />
                        {user?.name ?? "Guest"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                        Seats
                      </div>
                      <div className="mt-0.5 font-semibold text-[#0F172A]">
                        {booking.seat_codes?.length
                          ? booking.seat_codes.join(", ")
                          : "General (GN)"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                        Tickets
                      </div>
                      <div className="mt-0.5 font-semibold text-[#0F172A]">
                        {booking.tickets}{" "}
                        {booking.tickets === 1 ? "ticket" : "tickets"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                        Total Paid
                      </div>
                      <div className="tabular-price mt-0.5 font-bold text-[#EA580C]">
                        {money(booking.total_price)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Perforated Divider with Semi-circle Ticket Notches */}
                <div className="relative flex items-center bg-white lg:flex-col">
                  <span
                    aria-hidden="true"
                    className="-ml-2.5 size-5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] lg:-mt-2.5 lg:ml-0"
                  />
                  <div className="flex-1 border-t border-dashed border-[#CBD5E1] lg:border-t-0 lg:border-l" />
                  <span
                    aria-hidden="true"
                    className="-mr-2.5 size-5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] lg:-mb-2.5 lg:mr-0"
                  />
                </div>

                {/* Right QR Pass Stub */}
                <div className="flex flex-row items-center justify-between gap-4 bg-[#F1F5F9] p-5 sm:px-6 lg:w-72 lg:flex-col lg:justify-center">
                  <TicketQrCode seed={qrValue} />

                  <div className="flex flex-col items-end gap-2.5 lg:w-full lg:items-center">
                    <div className="tabular-price text-lg font-bold text-[#0F172A]">
                      {money(booking.total_price)}
                    </div>
                    <div className="flex flex-wrap justify-end gap-2 lg:w-full lg:justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          downloadOfflinePass(booking, user?.name ?? "Attendee")
                        }
                        className="btn-secondary min-h-9 bg-white px-3 py-1.5 text-xs"
                      >
                        <Download size={13} aria-hidden="true" />
                        Save Pass
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="btn-secondary min-h-9 bg-white px-3 py-1.5 text-xs"
                      >
                        <Printer size={13} aria-hidden="true" />
                        Print
                      </button>
                      {canCancel && (
                        <button
                          type="button"
                          className="btn-secondary min-h-9 bg-white px-3 py-1.5 text-xs"
                          onClick={() => {
                            cancelMutation.reset();
                            setPendingCancel(booking);
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <Pagination
        offset={offset}
        count={bookingsQuery.data?.length ?? 0}
        pageSize={PAGE_SIZE}
        onChange={setOffset}
      />

      {pendingCancel && (
        <Modal
          title="Cancel booking"
          onClose={() => setPendingCancel(null)}
          busy={cancelMutation.isPending}
        >
          <p className="text-sm leading-relaxed text-[#475569]">
            Cancel <strong>{pendingCancel.tickets}</strong>{" "}
            {pendingCancel.tickets === 1 ? "ticket" : "tickets"} for{" "}
            <strong className="text-[#0F172A]">
              {pendingCancel.event.name}
            </strong>
            ? Seats will be returned immediately.
          </p>
          <FormError error={cancelMutation.error} />
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className="btn-secondary"
              disabled={cancelMutation.isPending}
              onClick={() => setPendingCancel(null)}
            >
              Keep booking
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate(pendingCancel.id)}
            >
              {cancelMutation.isPending
                ? "Cancelling…"
                : "Confirm cancellation"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
