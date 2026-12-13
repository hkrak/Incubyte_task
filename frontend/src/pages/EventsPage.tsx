import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { request } from "../api";
import {
  EmptyState,
  EventMeta,
  Field,
  FormError,
  Modal,
  Pagination,
  useNow,
} from "../components";
import { money, ticketTotal } from "../format";
import { useSession } from "../session";
import { categories, type Booking, type Event } from "../types";

const PAGE_SIZE = 12;

function BookModal({
  event,
  onClose,
  onBooked,
}: {
  event: Event;
  onClose: () => void;
  onBooked: () => void;
}) {
  const { token } = useSession();
  const queryClient = useQueryClient();
  const [qty, setQty] = useState("1");
  const tickets = Number(qty);
  const valid =
    Number.isInteger(tickets) &&
    tickets >= 1 &&
    tickets <= Math.min(event.seats_available, 1_000_000);
  const now = useNow();
  const started = new Date(event.starts_at).getTime() <= now;

  const booking = useMutation({
    mutationFn: () =>
      request<Booking>(`/events/${event.id}/book`, token, {
        method: "POST",
        body: JSON.stringify({ tickets }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["bookings"] }),
      ]);
      onBooked();
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });

  return (
    <Modal title="Book tickets" onClose={onClose} busy={booking.isPending}>
      <div>
        <span
          className={`inline-block rounded-md px-2.5 py-0.5 text-xs font-semibold capitalize badge-${event.category}`}
        >
          {event.category}
        </span>
        <h3 className="mt-2 text-lg font-bold text-slate-900">{event.name}</h3>
        <div className="mt-2">
          <EventMeta event={event} />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !started) booking.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Field
          label="Number of tickets"
          name="tickets"
          type="number"
          min={1}
          max={Math.min(event.seats_available, 1_000_000)}
          step={1}
          required
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
        <p className="text-xs text-slate-500">
          {event.seats_available} seats available · {money(event.ticket_price)}{" "}
          per ticket
        </p>
        <div className="flex items-center justify-between border-t border-slate-200 pt-4">
          <span className="text-sm font-medium text-slate-700">Total</span>
          <strong className="text-2xl font-bold text-slate-900">
            {valid ? money(ticketTotal(event.ticket_price, tickets)) : "—"}
          </strong>
        </div>
        <FormError error={booking.error} />
        <button
          className="btn-primary w-full"
          disabled={!valid || started || booking.isPending}
        >
          {started
            ? "Started"
            : booking.isPending
              ? "Booking…"
              : "Confirm booking"}
        </button>
      </form>
    </Modal>
  );
}

/** Dashboard displaying upcoming events, multi-filter search, and ticket booking. */
export default function EventsPage() {
  const { token } = useSession();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Event | null>(null);
  const [notice, setNotice] = useState("");
  const [filterError, setFilterError] = useState("");
  const now = useNow();

  const hasFilters = Object.keys(filters).length > 0;
  const params = new URLSearchParams({
    ...filters,
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });

  const eventsQuery = useQuery({
    queryKey: ["events", hasFilters ? "search" : "list", filters, offset],
    queryFn: ({ signal }) =>
      request<Event[]>(
        `${hasFilters ? "/events/search" : "/events"}?${params.toString()}`,
        token,
        { signal },
      ),
  });

  function applySearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = new FormData(e.currentTarget);
    const next: Record<string, string> = {};
    const name = String(raw.get("name") ?? "").trim();
    const venue = String(raw.get("venue") ?? "").trim();
    const category = String(raw.get("category") ?? "").trim();
    const dateFrom = String(raw.get("date_from") ?? "").trim();
    const dateTo = String(raw.get("date_to") ?? "").trim();
    const minPrice = String(raw.get("min_price") ?? "").trim();
    const maxPrice = String(raw.get("max_price") ?? "").trim();

    if (dateFrom && dateTo && dateFrom > dateTo) {
      setFilterError("Start date must be before or equal to end date.");
      return;
    }
    if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) {
      setFilterError("Minimum price must not exceed maximum price.");
      return;
    }
    setFilterError("");
    if (name) next.name = name;
    if (venue) next.venue = venue;
    if (category) next.category = category;
    if (dateFrom)
      next.date_from = new Date(`${dateFrom}T00:00:00`).toISOString();
    if (dateTo) next.date_to = new Date(`${dateTo}T23:59:59`).toISOString();
    if (minPrice) next.min_price = minPrice;
    if (maxPrice) next.max_price = maxPrice;
    setOffset(0);
    setFilters(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-widest text-emerald-800 uppercase">
            Live Schedule
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
            Upcoming events
          </h1>
        </div>
      </header>

      <form
        onSubmit={applySearch}
        className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field label="Search name" name="name" placeholder="Concert, Summit…" />
        <Field label="Venue" name="venue" placeholder="Hall, Arena…" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter-category">Category</label>
          <select id="filter-category" name="category" defaultValue="">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field
            label="Min price"
            name="min_price"
            type="number"
            min={0}
            step="0.01"
          />
          <Field
            label="Max price"
            name="max_price"
            type="number"
            min={0}
            step="0.01"
          />
        </div>
        <Field label="From date" name="date_from" type="date" />
        <Field label="To date" name="date_to" type="date" />
        <div className="flex items-end gap-2 sm:col-span-2">
          <button type="submit" className="btn-primary flex-1">
            <Search size={16} aria-hidden="true" />
            Search
          </button>
          <button
            type="reset"
            className="btn-secondary"
            onClick={() => {
              setFilterError("");
              setOffset(0);
              setFilters({});
            }}
          >
            Reset
          </button>
        </div>
        {filterError && (
          <p
            role="alert"
            className="text-sm text-rose-700 sm:col-span-2 lg:col-span-4"
          >
            {filterError}
          </p>
        )}
      </form>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {notice}
        </div>
      )}

      {eventsQuery.isPending && (
        <p role="status" className="py-10 text-center text-sm text-slate-500">
          Loading upcoming events…
        </p>
      )}
      <FormError error={eventsQuery.error} />

      {eventsQuery.data?.length === 0 && (
        <EmptyState title="No matching events">
          <p>Try adjusting your search filters or check back later.</p>
        </EmptyState>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {eventsQuery.data?.map((event) => {
          const started = new Date(event.starts_at).getTime() <= now;
          const soldOut = event.seats_available === 0;
          return (
            <article
              key={event.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-md px-2.5 py-0.5 text-xs font-semibold capitalize badge-${event.category}`}
                  >
                    {event.category}
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    {event.event_code}
                  </span>
                </div>
                <h2 className="mt-3 text-xl font-bold text-slate-900">
                  {event.name}
                </h2>
                <div className="mt-3">
                  <EventMeta event={event} />
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-4">
                <div>
                  <div className="text-lg font-bold text-slate-900">
                    {money(event.ticket_price)}
                  </div>
                  <div
                    className={`text-xs font-medium ${soldOut ? "text-rose-700" : "text-emerald-700"}`}
                  >
                    {soldOut
                      ? "Sold out"
                      : `${event.seats_available} seats available`}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={started || soldOut}
                  onClick={() => {
                    setNotice("");
                    setSelected(event);
                  }}
                >
                  {started ? "Started" : soldOut ? "Sold out" : "Book"}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <Pagination
        offset={offset}
        count={eventsQuery.data?.length ?? 0}
        pageSize={PAGE_SIZE}
        onChange={setOffset}
      />

      {selected && (
        <BookModal
          event={selected}
          onClose={() => setSelected(null)}
          onBooked={() => {
            setSelected(null);
            setNotice("Booking confirmed! View your tickets in My Bookings.");
          }}
        />
      )}
    </div>
  );
}
