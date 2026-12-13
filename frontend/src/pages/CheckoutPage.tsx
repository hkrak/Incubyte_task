import { useEffect, useMemo, useRef, useState } from "react";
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
  Clock,
  Minus,
  Move,
  Plus,
  RotateCcw,
  Tag,
  Ticket,
  X,
} from "lucide-react";
import { request } from "../api";
import {
  CategoryBadge,
  EventMeta,
  FormError,
  VenueStageElement,
  seatTierLabel,
} from "../components";
import { calculateCheckoutPreview, formatCountdown, money } from "../format";
import { useSession } from "../session";
import type { SeatHold, SeatItem, SeatMapResponse } from "../types";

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

function saveHoldId(eventId: string, holdId: string | null): void {
  try {
    if (typeof window.localStorage?.setItem !== "function") return;
    if (holdId) {
      window.localStorage.setItem(`${HOLD_STORAGE_PREFIX}${eventId}`, holdId);
    } else {
      window.localStorage.removeItem(`${HOLD_STORAGE_PREFIX}${eventId}`);
    }
  } catch {
    // Ignore storage errors.
  }
}

/** Material Design 3 interactive seat map, promo calculator, and sticky checkout bar. */
export default function CheckoutPage() {
  const { eventId = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token } = useSession();
  const queryClient = useQueryClient();

  const urlHoldId = searchParams.get("hold") || readSavedHoldId(eventId);

  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<string | null>(null);
  const [promoError, setPromoError] = useState("");
  const [hold, setHold] = useState<SeatHold | null>(null);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistanceRef = useRef<number | null>(null);
  const dragMovedRef = useRef(false);

  const seatMapQuery = useQuery({
    queryKey: ["seat-map", eventId],
    queryFn: ({ signal }) =>
      request<SeatMapResponse>(`/events/${eventId}/seats`, token, { signal }),
    enabled: Boolean(eventId),
  });

  const restoredHoldQuery = useQuery({
    queryKey: ["hold", urlHoldId],
    queryFn: ({ signal }) =>
      request<SeatHold>(`/holds/${urlHoldId}`, token, { signal }),
    enabled: Boolean(urlHoldId),
    retry: false,
  });

  useEffect(() => {
    const candidate =
      restoredHoldQuery.data ?? seatMapQuery.data?.active_hold ?? null;
    if (!candidate) return;
    if (candidate.status === "active") {
      setHold(candidate);
      setSelectedSeats(candidate.seat_codes);
      setAppliedPromo(candidate.promo_code);
      setPromoInput(candidate.promo_code ?? "");
      setExpiredNotice(false);
      saveHoldId(eventId, candidate.id);
    } else if (candidate.status === "expired") {
      setHold(null);
      setExpiredNotice(true);
      saveHoldId(eventId, null);
    }
  }, [restoredHoldQuery.data, seatMapQuery.data?.active_hold, eventId]);

  useEffect(() => {
    if (!hold || hold.status !== "active") return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (new Date(hold.expires_at).getTime() <= current) {
        setHold(null);
        setSelectedSeats([]);
        setExpiredNotice(true);
        saveHoldId(eventId, null);
        setSearchParams({}, { replace: true });
        void queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hold, eventId, queryClient, setSearchParams]);

  const holdMutation = useMutation({
    mutationFn: (payload: {
      seat_codes: string[];
      promo_code: string | null;
    }) =>
      request<SeatHold>(`/events/${eventId}/holds`, token, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (created) => {
      setHold(created);
      setExpiredNotice(false);
      setAppliedPromo(created.promo_code);
      saveHoldId(eventId, created.id);
      setSearchParams({ hold: created.id }, { replace: true });
      void queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["seat-map", eventId] });
    },
  });

  const promoMutation = useMutation({
    mutationFn: ({
      holdId,
      promo_code,
    }: {
      holdId: string;
      promo_code: string | null;
    }) =>
      request<SeatHold>(`/holds/${holdId}/promo`, token, {
        method: "POST",
        body: JSON.stringify({ promo_code }),
      }),
    onSuccess: (updated) => {
      setHold(updated);
      setAppliedPromo(updated.promo_code);
      setPromoError("");
    },
    onError: (err) => {
      setPromoError(
        err instanceof Error ? err.message : "Could not apply promo code.",
      );
    },
  });

  const event = seatMapQuery.data?.event;
  const seats = seatMapQuery.data?.seats ?? [];

  const rows = useMemo(() => {
    const grouped = new Map<string, SeatItem[]>();
    for (const seat of seats) {
      const list = grouped.get(seat.row) ?? [];
      list.push(seat);
      grouped.set(seat.row, list);
    }
    return Array.from(grouped.entries());
  }, [seats]);

  const seatsMatchHold =
    hold !== null &&
    hold.status === "active" &&
    hold.seat_codes.length === selectedSeats.length &&
    hold.seat_codes.every((s) => selectedSeats.includes(s));

  const pricing = useMemo(() => {
    if (seatsMatchHold && hold) return hold.pricing;
    if (!event) return calculateCheckoutPreview("0.00", 0);
    return calculateCheckoutPreview(
      event.ticket_price,
      selectedSeats.length,
      appliedPromo,
    );
  }, [seatsMatchHold, hold, event, selectedSeats.length, appliedPromo]);

  const remainingSeconds =
    hold && hold.status === "active"
      ? Math.max(
          0,
          Math.floor((new Date(hold.expires_at).getTime() - nowMs) / 1000),
        )
      : null;

  function toggleSeat(seat: SeatItem) {
    if (dragMovedRef.current) return;
    if (seat.status === "held" || seat.status === "confirmed") return;
    setExpiredNotice(false);
    setSelectedSeats((prev) =>
      prev.includes(seat.seat_code)
        ? prev.filter((c) => c !== seat.seat_code)
        : prev.length < 20
          ? [...prev, seat.seat_code]
          : prev,
    );
  }

  function handleApplyPromo() {
    const normalized = promoInput.trim().toUpperCase() || null;
    setPromoError("");

    if (normalized && normalized !== "EXPRESS10" && normalized !== "FLAT100") {
      setPromoError("Invalid promo code. Try EXPRESS10 or FLAT100.");
      return;
    }
    if (
      normalized === "FLAT100" &&
      event &&
      Number(event.ticket_price) * Math.max(1, selectedSeats.length) < 500
    ) {
      setPromoError("FLAT100 requires a base order of at least ₹500.00.");
      return;
    }

    if (seatsMatchHold && hold) {
      promoMutation.mutate({ holdId: hold.id, promo_code: normalized });
    } else {
      setAppliedPromo(normalized);
    }
  }

  async function handleProceedToPay() {
    if (selectedSeats.length === 0) return;
    if (seatsMatchHold && hold) {
      navigate(`/events/${eventId}/payment?hold=${hold.id}`);
      return;
    }
    const created = await holdMutation.mutateAsync({
      seat_codes: selectedSeats,
      promo_code: appliedPromo,
    });
    navigate(`/events/${eventId}/payment?hold=${created.id}`);
  }

  const seatBtnClass = (unavailable: boolean, isSelected: boolean) =>
    unavailable
      ? "cursor-not-allowed border-[#CBD5E1] bg-[#E2E8F0] text-slate-400"
      : isSelected
        ? "scale-[1.03] border-[#1D4ED8] bg-[#2563EB] text-white shadow-sm ring-2 ring-[#BFDBFE]"
        : "border-[#93C5FD]/80 bg-white text-[#0F172A] ring-1 ring-[#E2E8F0] hover:border-[#2563EB] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]";

  return (
    <div className="flex min-h-[calc(100dvh-140px)] w-full flex-col justify-between">
      <div className="w-full px-4 py-6 pb-10 sm:px-6 lg:px-10">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold text-[#2563EB] transition hover:bg-[#EFF6FF]"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Events
          </Link>

          {remainingSeconds !== null && (
            <div
              role="timer"
              aria-live="polite"
              className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold ${
                remainingSeconds <= 60
                  ? "border border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]"
                  : "border border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]"
              }`}
            >
              <Clock size={14} aria-hidden="true" />
              Seat Hold: {formatCountdown(remainingSeconds)}
            </div>
          )}
        </div>

        {seatMapQuery.isPending && (
          <p
            role="status"
            className="rounded-[28px] border border-[#E2E8F0] bg-white py-12 text-center text-sm font-medium text-[#475569]"
          >
            Loading seat map…
          </p>
        )}
        <FormError error={seatMapQuery.error} />

        {expiredNotice && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FDE68A] bg-[#FEF3C7] px-5 py-4 text-sm font-medium text-[#92400E]"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle size={18} aria-hidden="true" />
              Seat hold timer expired (00:00). Released seats are available
              again — please re-select your seats.
            </span>
            <button
              type="button"
              onClick={() => {
                setExpiredNotice(false);
                void queryClient.invalidateQueries({
                  queryKey: ["seat-map", eventId],
                });
              }}
              className="btn-tonal min-h-9 px-4 py-1.5 text-xs"
            >
              Re-select seats
            </button>
          </div>
        )}

        {event && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: M3 Interactive Seat Map Surface */}
            <section className="rounded-[28px] border border-[#E2E8F0] bg-white p-4 shadow-xs sm:p-6 lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <CategoryBadge category={event.category} />
                    <span className="rounded-full bg-[#DBEAFE] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#1E3A8A]">
                      {event.event_code}
                    </span>
                  </div>
                  <h1 className="mt-2.5 text-2xl font-bold text-[#0F172A]">
                    {event.name}
                  </h1>
                  <div className="mt-2">
                    <EventMeta event={event} />
                  </div>
                </div>

                {/* M3 Zoom Pill Toolbar */}
                <div className="flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] p-1">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() =>
                      setScale((s) =>
                        Math.max(0.8, Number((s - 0.2).toFixed(2))),
                      )
                    }
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-[#475569] hover:bg-[#DBEAFE] hover:text-[#1E3A8A]"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="min-w-12 text-center text-xs font-semibold text-[#0F172A]">
                    {Math.round(scale * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() =>
                      setScale((s) =>
                        Math.min(2.2, Number((s + 0.2).toFixed(2))),
                      )
                    }
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-[#475569] hover:bg-[#DBEAFE] hover:text-[#1E3A8A]"
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset view"
                    onClick={() => {
                      setScale(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-[#475569] hover:bg-[#DBEAFE] hover:text-[#1E3A8A]"
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>

              {/* Legend */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-[#475569]">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-xs border border-[#93C5FD] bg-white" />{" "}
                    Available
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-xs bg-[#2563EB]" /> Selected
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-xs bg-[#E2E8F0]" /> Locked /
                    Unavailable
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                  <Move size={12} aria-hidden="true" /> Pinch or drag to pan
                </span>
              </div>

              {/* Zoomable & Pannable Viewport */}
              <div
                data-testid="seat-map-viewport"
                className="mt-4 overflow-hidden rounded-[24px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 touch-none select-none"
                onWheel={(e) => {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    setScale((s) =>
                      Math.min(
                        2.2,
                        Math.max(
                          0.8,
                          Number((s - e.deltaY * 0.002).toFixed(2)),
                        ),
                      ),
                    );
                  }
                }}
                onPointerDown={(e) => {
                  pointersRef.current.set(e.pointerId, {
                    x: e.clientX,
                    y: e.clientY,
                  });
                  dragMovedRef.current = false;
                  if (pointersRef.current.size === 2) {
                    const pts = Array.from(pointersRef.current.values());
                    pinchDistanceRef.current = Math.hypot(
                      pts[0].x - pts[1].x,
                      pts[0].y - pts[1].y,
                    );
                  }
                }}
                onPointerMove={(e) => {
                  const prev = pointersRef.current.get(e.pointerId);
                  if (!prev) return;
                  const dx = e.clientX - prev.x;
                  const dy = e.clientY - prev.y;
                  pointersRef.current.set(e.pointerId, {
                    x: e.clientX,
                    y: e.clientY,
                  });

                  if (pointersRef.current.size === 2) {
                    const pts = Array.from(pointersRef.current.values());
                    const nextDist = Math.hypot(
                      pts[0].x - pts[1].x,
                      pts[0].y - pts[1].y,
                    );
                    if (pinchDistanceRef.current) {
                      const ratio = nextDist / pinchDistanceRef.current;
                      setScale((s) =>
                        Math.min(
                          2.2,
                          Math.max(0.8, Number((s * ratio).toFixed(2))),
                        ),
                      );
                    }
                    pinchDistanceRef.current = nextDist;
                    dragMovedRef.current = true;
                  } else if (
                    pointersRef.current.size === 1 &&
                    scale > 1 &&
                    (Math.abs(dx) > 3 || Math.abs(dy) > 3)
                  ) {
                    dragMovedRef.current = true;
                    setPan((p) => ({
                      x: Math.max(-160, Math.min(160, p.x + dx)),
                      y: Math.max(-160, Math.min(160, p.y + dy)),
                    }));
                  }
                }}
                onPointerUp={(e) => {
                  pointersRef.current.delete(e.pointerId);
                  if (pointersRef.current.size < 2) {
                    pinchDistanceRef.current = null;
                  }
                }}
                onPointerCancel={(e) => {
                  pointersRef.current.delete(e.pointerId);
                  pinchDistanceRef.current = null;
                }}
              >
                <div
                  className="mx-auto flex w-fit flex-col items-center gap-3 transition-transform duration-75"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
                    transformOrigin: "center top",
                  }}
                >
                  {event.category === "sports" ? (
                    (() => {
                      const northRows = rows.filter((_, i) => i % 4 === 0);
                      const southRows = rows.filter((_, i) => i % 4 === 1);
                      const westRows = rows.filter((_, i) => i % 4 === 2);
                      const eastRows = rows.filter((_, i) => i % 4 === 3);

                      const renderStadiumSeat = (
                        seat: SeatItem,
                        standLabel: string,
                      ) => {
                        const isSelected = selectedSeats.includes(
                          seat.seat_code,
                        );
                        const unavailable =
                          seat.status === "held" || seat.status === "confirmed";
                        return (
                          <button
                            key={seat.seat_code}
                            type="button"
                            disabled={unavailable}
                            aria-pressed={isSelected}
                            aria-label={`Seat ${seat.seat_code}`}
                            title={`Seat ${seat.seat_code} · ${standLabel}`}
                            onClick={() => toggleSeat(seat)}
                            className={`min-h-8 min-w-8 cursor-pointer rounded-t-lg rounded-b-xs border-b-[3px] px-1 text-[10px] font-semibold transition sm:min-h-9 sm:min-w-9 sm:text-[11px] ${seatBtnClass(unavailable, isSelected)}`}
                          >
                            {seat.seat_code}
                          </button>
                        );
                      };

                      const renderHorizontalStand = (
                        standRows: [string, SeatItem[]][],
                        label: string,
                      ) =>
                        standRows.length > 0 && (
                          <div className="flex flex-col items-center gap-1.5">
                            <span className="rounded-full bg-[#DBEAFE] px-3 py-0.5 text-[10px] font-semibold tracking-wider text-[#1E3A8A] uppercase">
                              {label}
                            </span>
                            {standRows.map(([rowLabel, rowSeats]) => (
                              <div
                                key={rowLabel}
                                className="flex items-center justify-center gap-1.5 sm:gap-2"
                              >
                                <span className="w-4 text-center text-[11px] font-semibold text-[#64748B]">
                                  {rowLabel}
                                </span>
                                <div className="grid grid-cols-4 gap-1 sm:gap-1.5">
                                  {rowSeats
                                    .slice(0, 4)
                                    .map((s) => renderStadiumSeat(s, label))}
                                </div>
                                <span
                                  aria-hidden="true"
                                  className="h-5 w-3 border-x border-dashed border-[#CBD5E1]"
                                />
                                <div className="grid grid-cols-4 gap-1 sm:gap-1.5">
                                  {rowSeats
                                    .slice(4, 8)
                                    .map((s) => renderStadiumSeat(s, label))}
                                </div>
                                <span className="w-4 text-center text-[11px] font-semibold text-[#64748B]">
                                  {rowLabel}
                                </span>
                              </div>
                            ))}
                          </div>
                        );

                      const renderSideStand = (
                        standRows: [string, SeatItem[]][],
                        label: string,
                      ) =>
                        standRows.length > 0 && (
                          <div className="flex flex-col items-center gap-1.5">
                            <span className="rounded-full bg-[#CCFBF1] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#115E59] uppercase">
                              {label}
                            </span>
                            <div className="flex gap-2">
                              {standRows.map(([rowLabel, rowSeats]) => (
                                <div
                                  key={rowLabel}
                                  className="flex flex-col items-center gap-1"
                                >
                                  <span className="text-[10px] font-semibold text-[#64748B]">
                                    {rowLabel}
                                  </span>
                                  <div className="grid grid-cols-2 gap-1">
                                    {rowSeats.map((s) =>
                                      renderStadiumSeat(s, label),
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );

                      return (
                        <div
                          data-testid="sports-stadium-bowl"
                          className="flex flex-col items-center gap-4"
                        >
                          {renderHorizontalStand(
                            northRows,
                            "North Stand · Courtside / Dugout",
                          )}

                          <div className="flex items-center justify-center gap-3 sm:gap-5">
                            {renderSideStand(westRows, "West Stand")}

                            <div className="rounded-2xl border border-[#CBD5E1] bg-white p-2.5 shadow-2xs sm:p-3">
                              <VenueStageElement
                                category="sports"
                                venue={event.venue}
                                eventName={event.name}
                              />
                            </div>

                            {renderSideStand(eastRows, "East Stand")}
                          </div>

                          {renderHorizontalStand(southRows, "South Stand")}

                          <p className="text-[11px] font-medium text-[#475569]">
                            360° Stadium Seating · Tap any stand seat around the
                            court
                          </p>
                        </div>
                      );
                    })()
                  ) : (
                    <>
                      <VenueStageElement
                        category={event.category}
                        venue={event.venue}
                        eventName={event.name}
                      />

                      <div className="mt-3 flex flex-col gap-2.5">
                        {rows.map(([rowLabel, rowSeats], idx) => {
                          const tier = seatTierLabel(event.category, rowLabel);
                          const prevTier =
                            idx > 0
                              ? seatTierLabel(event.category, rows[idx - 1][0])
                              : null;
                          const showTierHeader = tier !== prevTier;
                          const leftWing = rowSeats.slice(0, 4);
                          const rightWing = rowSeats.slice(4, 8);

                          const renderSeatButton = (seat: SeatItem) => {
                            const isSelected = selectedSeats.includes(
                              seat.seat_code,
                            );
                            const unavailable =
                              seat.status === "held" ||
                              seat.status === "confirmed";
                            return (
                              <button
                                key={seat.seat_code}
                                type="button"
                                disabled={unavailable}
                                aria-pressed={isSelected}
                                aria-label={`Seat ${seat.seat_code}`}
                                title={`Seat ${seat.seat_code} · ${tier}`}
                                onClick={() => toggleSeat(seat)}
                                className={`min-h-9 min-w-9 cursor-pointer rounded-t-lg rounded-b-xs border-b-[3px] px-1 text-[11px] font-semibold transition ${seatBtnClass(unavailable, isSelected)}`}
                              >
                                {seat.seat_code}
                              </button>
                            );
                          };

                          return (
                            <div
                              key={rowLabel}
                              className="flex flex-col gap-1.5"
                            >
                              {showTierHeader && (
                                <div className="mt-1 flex items-center gap-2">
                                  <span className="h-px flex-1 bg-[#E2E8F0]" />
                                  <span className="rounded-full bg-[#DBEAFE] px-3 py-0.5 text-[10px] font-semibold tracking-wider text-[#1E3A8A] uppercase">
                                    {tier}
                                  </span>
                                  <span className="h-px flex-1 bg-[#E2E8F0]" />
                                </div>
                              )}
                              <div className="flex items-center justify-center gap-2">
                                <span className="w-5 text-center text-xs font-semibold text-[#64748B]">
                                  {rowLabel}
                                </span>
                                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                                  {leftWing.map(renderSeatButton)}
                                </div>
                                <div
                                  aria-hidden="true"
                                  className="flex w-5 items-center justify-center sm:w-8"
                                >
                                  <span className="h-6 w-px border-l border-dashed border-[#CBD5E1]" />
                                </div>
                                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                                  {rightWing.map(renderSeatButton)}
                                </div>
                                <span className="w-5 text-center text-xs font-semibold text-[#64748B]">
                                  {rowLabel}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <p className="mt-2 text-[11px] font-medium text-[#475569]">
                        All eyes this way · Tap any individual seat to add or
                        remove
                      </p>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Right: M3 Order Summary, Promo Code & Fee/GST Math */}
            <aside className="flex flex-col gap-5 rounded-[28px] border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6 lg:col-span-4">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#0F172A]">
                <Ticket
                  size={18}
                  className="text-[#2563EB]"
                  aria-hidden="true"
                />
                Order Summary
              </h2>

              <div className="rounded-2xl bg-[#F1F5F9] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
                    Seat Count:{" "}
                    <span className="text-sm font-bold text-[#2563EB]">
                      {selectedSeats.length}
                    </span>
                  </div>
                  {selectedSeats.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSeats([])}
                      className="cursor-pointer text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                <div className="mt-1 text-[11px] font-medium text-[#475569]">
                  Seat Numbers Selected:
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedSeats.length === 0 ? (
                    <span className="text-xs text-[#64748B]">
                      Tap seats on the map to select your spots.
                    </span>
                  ) : (
                    selectedSeats.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() =>
                          setSelectedSeats((prev) =>
                            prev.filter((item) => item !== code),
                          )
                        }
                        aria-label={`Remove seat ${code}`}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#2563EB] px-2.5 py-0.5 font-mono text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        {code}
                        <X size={11} aria-hidden="true" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Promo Code */}
              <div className="flex flex-col gap-2 scroll-mb-36">
                <label
                  htmlFor="promo-code"
                  className="flex items-center gap-1.5"
                >
                  <Tag size={12} aria-hidden="true" />
                  Promo code
                </label>
                <div className="flex gap-2">
                  <input
                    id="promo-code"
                    name="promo_code"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="EXPRESS10 or FLAT100"
                    className="flex-1 uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    disabled={promoMutation.isPending}
                    className="btn-tonal shrink-0 px-4 text-xs"
                  >
                    {promoMutation.isPending ? "Applying…" : "Apply Promo"}
                  </button>
                </div>
                {promoError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-[#DC2626]"
                  >
                    {promoError}
                  </p>
                )}
                {pricing.promo_code && !promoError && (
                  <p className="text-xs font-medium text-[#059669]">
                    Promo {pricing.promo_code} applied (-
                    {money(pricing.discount_amount)})
                  </p>
                )}
              </div>

              {/* Exact Fee & Tax Breakdown */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs">
                <div className="flex justify-between text-[#475569]">
                  <span>
                    Base Price ({pricing.tickets} × {money(event.ticket_price)})
                  </span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(pricing.base_amount)}
                  </span>
                </div>
                {Number(pricing.discount_amount) > 0 && (
                  <div className="mt-1.5 flex justify-between text-[#059669]">
                    <span>Promo Discount ({pricing.promo_code})</span>
                    <span className="tabular-price font-semibold">
                      -{money(pricing.discount_amount)}
                    </span>
                  </div>
                )}
                <div className="mt-1.5 flex justify-between text-[#475569]">
                  <span>Convenience Fee (₹25 × {pricing.tickets})</span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(pricing.convenience_fee)}
                  </span>
                </div>
                <div className="mt-1.5 flex justify-between text-[#475569]">
                  <span>GST (18% on fee)</span>
                  <span className="tabular-price font-semibold text-[#0F172A]">
                    {money(pricing.gst_amount)}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[#E2E8F0] pt-3">
                  <span className="text-sm font-semibold text-[#0F172A]">
                    Grand Total
                  </span>
                  <strong className="tabular-price text-xl font-bold text-[#EA580C]">
                    {money(pricing.total_amount)}
                  </strong>
                </div>
              </div>

              <FormError error={holdMutation.error} />
            </aside>
          </div>
        )}
      </div>

      {/* Material 3 Sticky Bottom Action Bar */}
      {event && (
        <div
          data-testid="sticky-checkout-bar"
          className="sticky bottom-0 z-20 w-full border-t border-[#E2E8F0] bg-white/95 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-md sm:px-6 lg:px-10"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#475569]">
                {selectedSeats.length === 0
                  ? "0 seats selected — click seats on map"
                  : `${selectedSeats.length} ${selectedSeats.length === 1 ? "seat" : "seats"}: ${selectedSeats.join(", ")}`}
              </div>
              <div className="tabular-price text-xl font-bold text-[#EA580C]">
                {money(pricing.total_amount)}
              </div>
              <div className="text-[11px] font-medium text-[#64748B]">
                Proceeding locks your selected seats for 2 min
              </div>
            </div>

            <button
              type="button"
              disabled={selectedSeats.length === 0 || holdMutation.isPending}
              onClick={() => void handleProceedToPay()}
              className="btn-primary min-w-[170px]"
            >
              {holdMutation.isPending ? "Locking seats…" : "Proceed to Pay"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
