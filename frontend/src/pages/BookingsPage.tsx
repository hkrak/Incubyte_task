import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "../api";
import {
  EmptyState,
  EventMeta,
  FormError,
  Modal,
  Pagination,
  useNow,
} from "../components";
import { formatDateTime, money } from "../format";
import { useSession } from "../session";
import type { Booking } from "../types";

const PAGE_SIZE = 12;

/** Lists the signed-in user's bookings and allows cancelling before event start. */
export default function BookingsPage() {
  const { token } = useSession();
  const queryClient = useQueryClient();
  const now = useNow();
  const [offset, setOffset] = useState(0);
  const [pendingCancel, setPendingCancel] = useState<Booking | null>(null);
  const [notice, setNotice] = useState("");

  const bookingsQuery = useQuery({
    queryKey: ["bookings", offset],
    queryFn: ({ signal }) =>
      request<Booking[]>(
        `/bookings/me?limit=${PAGE_SIZE}&offset=${offset}`,
        token,
        { signal },
      ),
  });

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

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-widest text-emerald-800 uppercase">
            Reservations
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
            My bookings
          </h1>
        </div>
        <Link className="btn-secondary" to="/">
          Browse events
        </Link>
      </header>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {notice}
        </div>
      )}

      {bookingsQuery.isPending && (
        <p role="status" className="py-10 text-center text-sm text-slate-500">
          Loading your bookings…
        </p>
      )}
      <FormError error={bookingsQuery.error} />

      {bookingsQuery.data?.length === 0 && (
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

      <div className="flex flex-col gap-4">
        {bookingsQuery.data?.map((booking) => {
          const started = new Date(booking.event.starts_at).getTime() <= now;
          const canCancel = booking.status === "confirmed" && !started;
          return (
            <article
              key={booking.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`rounded-md px-2.5 py-0.5 text-xs font-semibold capitalize ${
                      booking.status === "confirmed"
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {booking.status}
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    Ref {booking.id.slice(0, 8)}
                  </span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-slate-900">
                  {booking.event.name}
                </h2>
                <div className="mt-2">
                  <EventMeta event={booking.event} />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Booked {formatDateTime(booking.booked_at)}
                </p>
              </div>

              <div className="flex flex-row items-center justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-col sm:items-end sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
                <div className="sm:text-right">
                  <div className="text-xl font-bold text-slate-900">
                    {money(booking.total_price)}
                  </div>
                  <div className="text-xs text-slate-600">
                    {booking.tickets}{" "}
                    {booking.tickets === 1 ? "ticket" : "tickets"}
                  </div>
                </div>
                {canCancel && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      cancelMutation.reset();
                      setPendingCancel(booking);
                    }}
                  >
                    Cancel
                  </button>
                )}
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
          <p className="text-sm text-slate-600">
            Cancel <strong>{pendingCancel.tickets}</strong>{" "}
            {pendingCancel.tickets === 1 ? "ticket" : "tickets"} for{" "}
            <strong>{pendingCancel.event.name}</strong>? Seats will be returned
            immediately.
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
