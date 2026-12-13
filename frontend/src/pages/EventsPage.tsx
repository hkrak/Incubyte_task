import { useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpDown,
  BadgeCheck,
  Clock,
  Flame,
  LayoutGrid,
  ListTree,
  Percent,
  RotateCcw,
  Search,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { request } from "../api";
import {
  CategoryBadge,
  CategoryIcon,
  EmptyState,
  EventMeta,
  FormError,
  Pagination,
  useNow,
} from "../components";
import { formatDateTime, money } from "../format";
import { useSession } from "../session";
import { categories, type Event } from "../types";

const PAGE_SIZE = 12;

type SortOption = "soonest" | "price_asc" | "price_desc" | "seats_desc";
type ViewMode = "cards" | "timeline";

const HOT_OFFERS = [
  {
    badge: "CUSTOM SEATS",
    title: "Pick Your Exact Spot",
    desc: "Interactive seat map tailored to every venue",
    tone: "bg-[#DBEAFE] text-[#1E40AF]",
    patch: null as Record<string, string> | null,
  },
  {
    badge: "UNDER ₹1,000",
    title: "Budget Picks",
    desc: "Explore live shows priced under ₹1,000",
    tone: "bg-[#FFEDD5] text-[#9A3412]",
    patch: { max_price: "1000" },
  },
  {
    badge: "BENGALURU",
    title: "City Spotlight",
    desc: "Concerts & tech summits in Bengaluru",
    tone: "bg-[#CCFBF1] text-[#115E59]",
    patch: { venue: "Bengaluru" },
  },
  {
    badge: "MUMBAI",
    title: "Stage & Theatre",
    desc: "Upcoming live productions in Mumbai",
    tone: "bg-[#FFE4E6] text-[#9F1239]",
    patch: { venue: "Mumbai" },
  },
];

/** Material Design 3 events discovery dashboard with filter chips and direct seat selection. */
export default function EventsPage() {
  const { token } = useSession();
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [selectedCategory, setSelectedCategory] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("soonest");
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [offset, setOffset] = useState(0);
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

  const sortedEvents = useMemo(() => {
    const list = eventsQuery.data ?? [];
    if (sortBy === "soonest") return list;
    const copy = [...list];
    if (sortBy === "price_asc") {
      copy.sort((a, b) => Number(a.ticket_price) - Number(b.ticket_price));
    } else if (sortBy === "price_desc") {
      copy.sort((a, b) => Number(b.ticket_price) - Number(a.ticket_price));
    } else if (sortBy === "seats_desc") {
      copy.sort((a, b) => b.seats_available - a.seats_available);
    }
    return copy;
  }, [eventsQuery.data, sortBy]);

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

  function selectQuickCategory(cat: string) {
    setSelectedCategory(cat);
    setFilterError("");
    setOffset(0);
    setFilters((prev) => {
      const next = { ...prev };
      if (cat) {
        next.category = cat;
      } else {
        delete next.category;
      }
      return next;
    });
  }

  function applyQuickPatch(patch: Record<string, string>) {
    setFilterError("");
    setOffset(0);
    if (formRef.current) {
      for (const [key, val] of Object.entries(patch)) {
        const input = formRef.current.elements.namedItem(key);
        if (input instanceof HTMLInputElement) {
          input.value = val;
        }
      }
    }
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function resetAllFilters() {
    formRef.current?.reset();
    setSelectedCategory("");
    setFilterError("");
    setOffset(0);
    setFilters({});
  }

  const activeFilterEntries = Object.entries(filters);

  return (
    <div className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 lg:px-10">
      {/* Material 3 Expressive Hero Search Card */}
      <section className="overflow-hidden rounded-[28px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#0F766E] p-6 text-white sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#99F6E4]/20 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-[#99F6E4] uppercase ring-1 ring-[#99F6E4]/30">
                <Ticket size={12} aria-hidden="true" />
                Live Schedule
              </span>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Upcoming events
              </h1>
              <p className="mt-1 text-sm text-slate-200">
                Explore concerts, conferences, theatre &amp; sports arenas —
                pick your seats and book instantly.
              </p>
            </div>

            <div className="hidden items-center gap-2 rounded-full bg-white/12 px-4 py-2 text-xs font-medium text-white ring-1 ring-white/20 backdrop-blur-xs md:flex">
              <ShieldCheck
                size={16}
                className="text-[#99F6E4]"
                aria-hidden="true"
              />
              Real-time seat inventory
            </div>
          </div>

          {/* M3 Filter Chips */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => selectQuickCategory("")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                selectedCategory === ""
                  ? "bg-white text-[#1E3A8A] shadow-xs"
                  : "border border-white/25 bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <Ticket size={13} aria-hidden="true" />
              All Events
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => selectQuickCategory(cat)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold capitalize transition ${
                  selectedCategory === cat
                    ? "bg-white text-[#1E3A8A] shadow-xs"
                    : "border border-white/25 bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <CategoryIcon category={cat} size={13} />
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* M3 Surface Search Controls */}
        <form
          ref={formRef}
          onSubmit={applySearch}
          className="bg-white p-5 sm:p-6"
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="search-name">Search name</label>
              <input
                id="search-name"
                name="name"
                placeholder="Concert, Summit…"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="search-venue">Venue</label>
              <input
                id="search-venue"
                name="venue"
                placeholder="Bengaluru, Hall, Arena…"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-category">Category</label>
              <select
                id="filter-category"
                name="category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c[0].toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="search-min-price">Min price</label>
                <input
                  id="search-min-price"
                  name="min_price"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="₹ 0"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="search-max-price">Max price</label>
                <input
                  id="search-max-price"
                  name="max_price"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="₹ Any"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="search-date-from">From date</label>
              <input id="search-date-from" name="date_from" type="date" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="search-date-to">To date</label>
              <input id="search-date-to" name="date_to" type="date" />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2">
              <button type="submit" className="btn-primary flex-1">
                <Search size={16} aria-hidden="true" />
                Search
              </button>
              <button
                type="reset"
                onClick={resetAllFilters}
                className="btn-secondary"
              >
                <RotateCcw size={14} aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>
          {filterError && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2 text-sm font-medium text-[#991B1B]"
            >
              {filterError}
            </p>
          )}
        </form>
      </section>

      {/* M3 Tonal Highlight Cards */}
      <section aria-label="Hot offers">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#475569] uppercase">
            <Percent size={15} className="text-[#EA580C]" aria-hidden="true" />
            Quick discover
          </h2>
          {activeFilterEntries.length > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="cursor-pointer text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Clear {activeFilterEntries.length} active{" "}
              {activeFilterEntries.length === 1 ? "filter" : "filters"}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HOT_OFFERS.map((offer) => (
            <button
              key={offer.title}
              type="button"
              onClick={() => offer.patch && applyQuickPatch(offer.patch)}
              className={`flex items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left shadow-2xs transition ${
                offer.patch
                  ? "cursor-pointer hover:border-[#93C5FD] hover:bg-[#F8FAFC] hover:shadow-sm"
                  : "cursor-default"
              }`}
            >
              <span
                className={`shrink-0 rounded-full px-3 py-1.5 text-[10px] font-semibold tracking-wider ${offer.tone}`}
              >
                {offer.badge}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-[#0F172A]">
                  {offer.title}
                </span>
                <span className="block truncate text-[11px] text-[#475569]">
                  {offer.desc}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-100 px-4 py-3 text-sm font-medium text-emerald-950"
        >
          <span className="flex items-center gap-2">
            <BadgeCheck size={18} aria-hidden="true" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="cursor-pointer text-xs font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* M3 Results & Segmented View Switcher Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold text-[#0F172A]">
            {eventsQuery.isPending
              ? "Searching events…"
              : `${sortedEvents.length} ${sortedEvents.length === 1 ? "Event" : "Events"} Found`}
          </span>
          <span className="hidden rounded-full bg-[#CCFBF1] px-3 py-0.5 text-xs font-semibold text-[#115E59] sm:inline">
            Interactive Seat Map
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* M3 Segmented Button */}
          <div className="inline-flex overflow-hidden rounded-full border border-[#CBD5E1] bg-[#F8FAFC]">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold transition ${
                viewMode === "cards"
                  ? "bg-[#DBEAFE] text-[#1E3A8A]"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              <LayoutGrid size={13} aria-hidden="true" />
              Tickets
            </button>
            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              className={`inline-flex cursor-pointer items-center gap-1.5 border-l border-[#CBD5E1] px-3.5 py-1.5 text-xs font-semibold transition ${
                viewMode === "timeline"
                  ? "bg-[#DBEAFE] text-[#1E3A8A]"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              <ListTree size={13} aria-hidden="true" />
              Timeline
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown
              size={14}
              className="text-[#475569]"
              aria-hidden="true"
            />
            <label htmlFor="sort-events" className="sr-only">
              Sort events
            </label>
            <select
              id="sort-events"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-auto rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-semibold text-[#0F172A]"
            >
              <option value="soonest">Sort: Soonest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="seats_desc">Most Seats</option>
            </select>
          </div>
        </div>
      </div>

      {eventsQuery.isPending && (
        <p
          role="status"
          className="rounded-[28px] border border-[#E2E8F0] bg-white py-12 text-center text-sm font-medium text-[#475569]"
        >
          Loading upcoming events…
        </p>
      )}
      <FormError error={eventsQuery.error} />

      {eventsQuery.data?.length === 0 && (
        <EmptyState title="No matching events">
          <p>Try adjusting your search filters or check back later.</p>
          {hasFilters && (
            <button
              type="button"
              className="btn-secondary"
              onClick={resetAllFilters}
            >
              Clear all filters
            </button>
          )}
        </EmptyState>
      )}

      {/* Material 3 Event Cards */}
      {viewMode === "cards" && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {sortedEvents.map((event) => {
            const started = new Date(event.starts_at).getTime() <= now;
            const soldOut = event.seats_available === 0;
            const fillingFast =
              !started && !soldOut && event.seats_available <= 20;

            return (
              <article
                key={event.id}
                className="flex flex-col justify-between overflow-hidden rounded-[24px] border border-[#E2E8F0] bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-lg hover:shadow-blue-900/5"
              >
                <div className="p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <CategoryBadge category={event.category} />
                      {fillingFast && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFEDD5] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A3412]">
                          <Flame size={11} aria-hidden="true" />
                          Filling fast
                        </span>
                      )}
                    </div>
                    <span className="tabular-price text-xl font-bold text-[#EA580C]">
                      {money(event.ticket_price)}
                    </span>
                  </div>

                  {/* Schedule Pill */}
                  <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#F1F5F9] px-3.5 py-2.5">
                    <span className="font-mono text-xs font-bold text-[#1E3A8A]">
                      {event.event_code}
                    </span>
                    <span className="flex flex-1 items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#2563EB]" />
                      <span className="h-px flex-1 border-b border-dashed border-[#CBD5E1]" />
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-[#2563EB] shadow-2xs ring-1 ring-[#E2E8F0]">
                        <CategoryIcon category={event.category} size={12} />
                      </span>
                      <span className="h-px flex-1 border-b border-dashed border-[#CBD5E1]" />
                      <ArrowRight
                        size={13}
                        className="text-[#0D9488]"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {formatDateTime(event.starts_at)}
                    </span>
                  </div>

                  <h2 className="mt-4 text-xl font-bold tracking-tight text-[#0F172A]">
                    {event.name}
                  </h2>

                  <div className="mt-2.5">
                    <EventMeta event={event} />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
                  <div>
                    <div
                      className={`text-xs font-semibold ${
                        soldOut
                          ? "text-[#DC2626]"
                          : fillingFast
                            ? "text-[#EA580C]"
                            : "text-[#059669]"
                      }`}
                    >
                      {soldOut
                        ? "Sold out"
                        : `${event.seats_available} seats available`}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      Pick custom seats · Instant E-Ticket
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-primary min-w-[110px]"
                    disabled={started || soldOut}
                    onClick={() => navigate(`/events/${event.id}/checkout`)}
                  >
                    {started ? "Started" : soldOut ? "Sold out" : "Book"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Material 3 Schedule Timeline */}
      {viewMode === "timeline" && sortedEvents.length > 0 && (
        <div className="overflow-hidden rounded-[24px] border border-[#E2E8F0] bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#0F172A] via-[#1E3A8A] to-[#0F766E] px-6 py-4 text-white">
            <div className="flex items-center gap-2.5">
              <Clock size={18} className="text-[#99F6E4]" aria-hidden="true" />
              <span className="text-sm font-semibold tracking-wide uppercase">
                Live Event Schedule Timeline
              </span>
            </div>
            <span className="rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white">
              Upcoming Order
            </span>
          </div>

          <div className="divide-y divide-[#E2E8F0]">
            {sortedEvents.map((event) => {
              const started = new Date(event.starts_at).getTime() <= now;
              const soldOut = event.seats_available === 0;
              return (
                <div
                  key={event.id}
                  className="flex flex-col gap-4 px-6 py-4 transition hover:bg-[#F8FAFC] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-4">
                    <div className="flex flex-col items-center pt-1">
                      <span
                        className={`size-3.5 rounded-full ring-4 ${
                          soldOut
                            ? "bg-[#DC2626] ring-[#FEE2E2]"
                            : "bg-[#2563EB] ring-[#DBEAFE]"
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#1D4ED8]">
                          {formatDateTime(event.starts_at)}
                        </span>
                        <span className="rounded-md bg-[#DBEAFE] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1E3A8A]">
                          {event.event_code}
                        </span>
                        <CategoryBadge category={event.category} />
                      </div>
                      <h2 className="mt-1 text-base font-bold text-[#0F172A]">
                        {event.name}
                      </h2>
                      <p className="text-xs text-[#475569]">{event.venue}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 pl-7 sm:justify-end sm:pl-0">
                    <div className="text-left sm:text-right">
                      <div className="tabular-price text-base font-bold text-[#EA580C]">
                        {money(event.ticket_price)}
                      </div>
                      <div className="text-xs font-semibold text-[#059669]">
                        {soldOut
                          ? "Sold out"
                          : `${event.seats_available} seats left`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary min-w-[100px]"
                      disabled={started || soldOut}
                      onClick={() => navigate(`/events/${event.id}/checkout`)}
                    >
                      {started ? "Started" : soldOut ? "Sold out" : "Book"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Pagination
        offset={offset}
        count={eventsQuery.data?.length ?? 0}
        pageSize={PAGE_SIZE}
        onChange={setOffset}
      />
    </div>
  );
}
