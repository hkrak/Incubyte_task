import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import {
  Calendar,
  MapPin,
  Mic2,
  Music,
  Theater,
  Ticket,
  Trophy,
  X,
} from "lucide-react";
import { ApiError } from "./api";
import { formatDateTime } from "./format";
import type { Category, Event } from "./types";

export function fieldErrors(error: unknown): Record<string, string> {
  return error instanceof ApiError ? error.fields : {};
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const message =
    error instanceof Error
      ? error.message
      : "Something went wrong. Please try again.";
  return (
    <div
      role="alert"
      className="rounded-2xl border border-[#FECACA] bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#991B1B]"
    >
      {message}
    </div>
  );
}

export function Field({
  label,
  error,
  ...props
}: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...props} />
      {error && (
        <span className="text-xs font-medium text-[#DC2626]">{error}</span>
      )}
    </div>
  );
}

export function CategoryIcon({
  category,
  size = 13,
}: {
  category: Category;
  size?: number;
}) {
  switch (category) {
    case "concert":
      return <Music size={size} aria-hidden="true" />;
    case "conference":
      return <Mic2 size={size} aria-hidden="true" />;
    case "sports":
      return <Trophy size={size} aria-hidden="true" />;
    case "theatre":
      return <Theater size={size} aria-hidden="true" />;
  }
}

export function CategoryBadge({ category }: { category: Category }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize badge-${category}`}
    >
      <CategoryIcon category={category} size={12} />
      {category}
    </span>
  );
}

/** Application header brand mark in Material Design 3 palette. */
export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`inline-flex size-10 items-center justify-center rounded-2xl ${
          light
            ? "bg-white/15 text-[#93C5FD] ring-1 ring-white/25"
            : "bg-gradient-to-br from-[#2563EB] to-[#0D9488] text-white shadow-sm shadow-blue-600/20"
        }`}
      >
        <Ticket size={20} aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={`text-base font-bold tracking-tight ${
            light ? "text-white" : "text-[#0F172A]"
          }`}
        >
          EventPulse
        </span>
        <span
          className={`mt-0.5 text-[10px] font-semibold tracking-wider uppercase ${
            light ? "text-[#99F6E4]" : "text-[#0D9488]"
          }`}
        >
          Live Tickets
        </span>
      </span>
    </div>
  );
}

/** Deterministic decorative QR matrix for E-Ticket pass display. */
export function TicketQrCode({ seed }: { seed: string }) {
  const size = 9;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const cells: boolean[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inCorner =
        (r < 3 && c < 3) ||
        (r < 3 && c >= size - 3) ||
        (r >= size - 3 && c < 3);
      if (inCorner) {
        const border =
          r === 0 ||
          r === 2 ||
          c === 0 ||
          c === 2 ||
          r === size - 1 ||
          r === size - 3 ||
          c === size - 1 ||
          c === size - 3;
        const center =
          (r === 1 && c === 1) ||
          (r === 1 && c === size - 2) ||
          (r === size - 2 && c === 1);
        cells.push(border || center);
      } else {
        const bit = (hash >>> ((r * size + c) % 24)) & 1;
        cells.push(bit === 1 || (r + c) % 3 === 0);
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="size-24 rounded-lg border border-[#D4E0F2] bg-white p-1.5"
      aria-label={`E-ticket QR code for ${seed}`}
      role="img"
    >
      {cells.map((filled, idx) =>
        filled ? (
          <rect
            key={idx}
            x={idx % size}
            y={Math.floor(idx / size)}
            width={0.9}
            height={0.9}
            rx={0.12}
            fill="#16233B"
          />
        ) : null,
      )}
    </svg>
  );
}

export function Modal({
  title,
  onClose,
  busy,
  wide = false,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      if (dialog.open) dialog.close();
      opener?.focus?.();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) onClose();
      }}
      className={`m-auto ${
        wide
          ? "w-[min(920px,calc(100vw-2rem))]"
          : "w-[min(560px,calc(100vw-2rem))]"
      } overflow-hidden rounded-[28px] border border-[#E2E8F0] bg-white p-0 shadow-2xl backdrop:bg-[#0F172A]/45 backdrop:backdrop-blur-[2px]`}
    >
      <div className="flex items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4 text-[#0F172A]">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-9 items-center justify-center rounded-full bg-[#DBEAFE] text-[#1D4ED8]">
            <Ticket size={17} aria-hidden="true" />
          </span>
          <h2 id={headingId} className="text-lg font-semibold">
            {title}
          </h2>
        </div>
        <button
          type="button"
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-[#475569] transition hover:bg-slate-200/70"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="flex flex-col gap-5 bg-white p-6">{children}</div>
    </dialog>
  );
}

export function EventMeta({ event }: { event: Event }) {
  return (
    <dl className="flex flex-col gap-2 text-sm text-[#475569]">
      <div className="flex items-center gap-2">
        <Calendar
          size={15}
          className="shrink-0 text-[#2563EB]"
          aria-hidden="true"
        />
        <dd className="font-medium text-[#0F172A]">
          {formatDateTime(event.starts_at)}
        </dd>
      </div>
      <div className="flex items-center gap-2">
        <MapPin
          size={15}
          className="shrink-0 text-[#EA580C]"
          aria-hidden="true"
        />
        <dd className="truncate text-[#475569]">{event.venue}</dd>
      </div>
    </dl>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-[28px] border border-[#E2E8F0] bg-white px-6 py-12 text-center shadow-xs">
      <div className="mx-auto mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-[#DBEAFE] text-[#1D4ED8]">
        <Ticket size={22} aria-hidden="true" />
      </div>
      <h3 className="text-lg font-semibold text-[#0F172A]">{title}</h3>
      <div className="mt-2 flex flex-col items-center gap-4 text-sm text-[#475569]">
        {children}
      </div>
    </div>
  );
}

export function Pagination({
  offset,
  count,
  pageSize,
  onChange,
}: {
  offset: number;
  count: number;
  pageSize: number;
  onChange: (nextOffset: number) => void;
}) {
  if (offset === 0 && count < pageSize) return null;
  return (
    <div className="mt-6 flex items-center justify-between rounded-full border border-[#E2E8F0] bg-white px-5 py-2.5 shadow-2xs">
      <button
        type="button"
        className="btn-secondary min-h-9 px-4 py-1.5 text-xs"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - pageSize))}
      >
        Previous
      </button>
      <span className="text-xs font-semibold text-[#475569]">
        Page {Math.floor(offset / pageSize) + 1}
      </span>
      <button
        type="button"
        className="btn-secondary min-h-9 px-4 py-1.5 text-xs"
        disabled={count < pageSize}
        onClick={() => onChange(offset + pageSize)}
      >
        Next
      </button>
    </div>
  );
}

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const ROW_TIER_MAP: Record<Category, [string, string, string]> = {
  theatre: ["Dress Circle (Front)", "Orchestra Tier", "Balcony Tier"],
  concert: ["Fan Pit (Front)", "Gold Zone", "Silver Arena"],
  conference: ["Executive Front", "Delegate Section", "General Seating"],
  sports: ["Courtside / Dugout", "Lower Bowl", "Upper Stand"],
};

export function seatTierLabel(category: Category, rowLabel: string): string {
  const [front, mid, rear] = ROW_TIER_MAP[category];
  if (rowLabel === "A") return front;
  if (rowLabel === "B" || rowLabel === "C") return mid;
  return rear;
}

/** Category-specific stage, podium, or sport-tailored stadium pitch/court visual. */
export function VenueStageElement({
  category,
  venue,
  eventName = "",
}: {
  category: Category;
  venue: string;
  eventName?: string;
}) {
  if (category === "theatre") {
    return (
      <div
        data-testid="venue-element-theatre"
        className="flex w-full max-w-lg flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 360 76"
          className="h-20 w-full max-w-md drop-shadow-xs"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="theatre-stage" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C2D12" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id="theatre-light" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Proscenium frame */}
          <rect x="20" y="6" width="320" height="58" rx="14" fill="#1E293B" />
          {/* Left & Right velvet curtains */}
          <path d="M20 12 Q48 34 38 64 L20 64 Z" fill="#9F1239" />
          <path d="M340 12 Q312 34 322 64 L340 64 Z" fill="#9F1239" />
          {/* Spotlight beams */}
          <polygon points="120,8 88,62 152,62" fill="url(#theatre-light)" />
          <polygon points="240,8 208,62 272,62" fill="url(#theatre-light)" />
          {/* Curved stage apron */}
          <path
            d="M44 50 Q180 76 316 50 L316 64 Q180 86 44 64 Z"
            fill="url(#theatre-stage)"
          />
          <text
            x="180"
            y="38"
            textAnchor="middle"
            fill="#FEF3C7"
            fontSize="11"
            fontWeight="800"
            letterSpacing="2.2"
          >
            THEATRE STAGE
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-[#9F1239] uppercase">
          Curved Proscenium Stage · {venue}
        </span>
      </div>
    );
  }

  if (category === "concert") {
    return (
      <div
        data-testid="venue-element-concert"
        className="flex w-full max-w-lg flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 360 78"
          className="h-20 w-full max-w-md drop-shadow-xs"
          aria-hidden="true"
        >
          {/* Left & right speaker stacks */}
          <rect x="18" y="14" width="24" height="40" rx="4" fill="#0F172A" />
          <circle
            cx="30"
            cy="26"
            r="6"
            fill="#334155"
            stroke="#FC790D"
            strokeWidth="1.5"
          />
          <circle
            cx="30"
            cy="42"
            r="7"
            fill="#334155"
            stroke="#FC790D"
            strokeWidth="1.5"
          />
          <rect x="318" y="14" width="24" height="40" rx="4" fill="#0F172A" />
          <circle
            cx="330"
            cy="26"
            r="6"
            fill="#334155"
            stroke="#FC790D"
            strokeWidth="1.5"
          />
          <circle
            cx="330"
            cy="42"
            r="7"
            fill="#334155"
            stroke="#FC790D"
            strokeWidth="1.5"
          />
          {/* Main concert stage + T-catwalk runway */}
          <rect x="52" y="10" width="256" height="36" rx="10" fill="#1E4079" />
          <rect x="156" y="42" width="48" height="28" rx="6" fill="#254B8A" />
          {/* Stage lighting truss dots */}
          <circle cx="90" cy="18" r="3" fill="#FDBA74" />
          <circle cx="135" cy="18" r="3" fill="#60A5FA" />
          <circle cx="180" cy="18" r="3" fill="#FDBA74" />
          <circle cx="225" cy="18" r="3" fill="#60A5FA" />
          <circle cx="270" cy="18" r="3" fill="#FDBA74" />
          <text
            x="180"
            y="34"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="11"
            fontWeight="800"
            letterSpacing="2"
          >
            MAIN CONCERT STAGE
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-[#1E4079] uppercase">
          Live Audio Rig &amp; Catwalk Runway · {venue}
        </span>
      </div>
    );
  }

  if (category === "conference") {
    return (
      <div
        data-testid="venue-element-conference"
        className="flex w-full max-w-lg flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 360 72"
          className="h-20 w-full max-w-md drop-shadow-xs"
          aria-hidden="true"
        >
          {/* Side monitors */}
          <rect
            x="14"
            y="16"
            width="44"
            height="30"
            rx="5"
            fill="#1E293B"
            stroke="#38BDF8"
            strokeWidth="1.5"
          />
          <rect
            x="302"
            y="16"
            width="44"
            height="30"
            rx="5"
            fill="#1E293B"
            stroke="#38BDF8"
            strokeWidth="1.5"
          />
          {/* Panoramic presentation screen */}
          <rect
            x="72"
            y="8"
            width="216"
            height="38"
            rx="8"
            fill="#0F2342"
            stroke="#60A5FA"
            strokeWidth="2"
          />
          {/* Speaker podium */}
          <rect x="164" y="48" width="32" height="16" rx="4" fill="#1E4079" />
          <circle cx="180" cy="44" r="4" fill="#F97316" />
          <text
            x="180"
            y="30"
            textAnchor="middle"
            fill="#E0F2FE"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="1"
          >
            KEYNOTE STAGE &amp; AV SCREEN
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-[#1E4079] uppercase">
          Speaker Podium &amp; Main Screen · {venue}
        </span>
      </div>
    );
  }

  const sportLabel = `${eventName} ${venue}`.toLowerCase();
  const isBadminton = /badminton|shuttle/i.test(sportLabel);
  const isTennis = /tennis|squash/i.test(sportLabel);
  const isCricket = /cricket|ipl|t20|odi/i.test(sportLabel);
  const isBasketball = /basketball|hoops|nba/i.test(sportLabel);

  if (isBadminton || isTennis) {
    const courtTitle = isBadminton ? "BADMINTON COURT" : "TENNIS COURT";
    const courtFill = isBadminton ? "#059669" : "#1D4ED8";
    const courtStroke = isBadminton ? "#065F46" : "#1E3A8A";
    return (
      <div
        data-testid="venue-element-sports"
        className="flex w-full flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 320 170"
          className="h-36 w-full max-w-[320px] drop-shadow-sm"
          aria-hidden="true"
        >
          <rect
            x="10"
            y="10"
            width="300"
            height="150"
            rx="14"
            fill={courtFill}
            stroke={courtStroke}
            strokeWidth="4"
          />
          {/* Outer doubles court */}
          <rect
            x="28"
            y="24"
            width="264"
            height="122"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          {/* Singles sidelines */}
          <line
            x1="28"
            y1="38"
            x2="292"
            y2="38"
            stroke="#E2E8F0"
            strokeWidth="1.2"
          />
          <line
            x1="28"
            y1="132"
            x2="292"
            y2="132"
            stroke="#E2E8F0"
            strokeWidth="1.2"
          />
          {/* Service lines */}
          <line
            x1="110"
            y1="24"
            x2="110"
            y2="146"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <line
            x1="210"
            y1="24"
            x2="210"
            y2="146"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          {/* Center service line */}
          <line
            x1="28"
            y1="85"
            x2="110"
            y2="85"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <line
            x1="210"
            y1="85"
            x2="292"
            y2="85"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          {/* Net across center */}
          <line
            x1="160"
            y1="16"
            x2="160"
            y2="154"
            stroke="#FDE68A"
            strokeWidth="3"
            strokeDasharray="4 3"
          />
          <rect
            x="72"
            y="71"
            width="176"
            height="28"
            rx="6"
            fill="#0F172A"
            fillOpacity="0.65"
          />
          <text
            x="160"
            y="89"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="1.1"
          >
            {courtTitle}
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-emerald-800 uppercase">
          {courtTitle} · 360° Stadium Bowl · {venue}
        </span>
      </div>
    );
  }

  if (isCricket) {
    return (
      <div
        data-testid="venue-element-sports"
        className="flex w-full flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 320 170"
          className="h-36 w-full max-w-[320px] drop-shadow-sm"
          aria-hidden="true"
        >
          <ellipse
            cx="160"
            cy="85"
            rx="148"
            ry="76"
            fill="#15803D"
            stroke="#14532D"
            strokeWidth="4"
          />
          <ellipse
            cx="160"
            cy="85"
            rx="132"
            ry="64"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <ellipse
            cx="160"
            cy="85"
            rx="82"
            ry="40"
            fill="none"
            stroke="#BBF7D0"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          {/* 22-yard pitch */}
          <rect
            x="116"
            y="73"
            width="88"
            height="24"
            rx="4"
            fill="#D6B88D"
            stroke="#FDE68A"
            strokeWidth="1.5"
          />
          <line
            x1="126"
            y1="73"
            x2="126"
            y2="97"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <line
            x1="194"
            y1="73"
            x2="194"
            y2="97"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <rect
            x="76"
            y="42"
            width="168"
            height="22"
            rx="6"
            fill="#0F172A"
            fillOpacity="0.65"
          />
          <text
            x="160"
            y="57"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="1.1"
          >
            CRICKET STADIUM
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-emerald-800 uppercase">
          Cricket Oval Pitch · 360° Bowl · {venue}
        </span>
      </div>
    );
  }

  if (isBasketball) {
    return (
      <div
        data-testid="venue-element-sports"
        className="flex w-full flex-col items-center gap-1.5"
      >
        <svg
          viewBox="0 0 320 170"
          className="h-36 w-full max-w-[320px] drop-shadow-sm"
          aria-hidden="true"
        >
          <rect
            x="12"
            y="12"
            width="296"
            height="146"
            rx="14"
            fill="#D97706"
            stroke="#78350F"
            strokeWidth="4"
          />
          <rect
            x="24"
            y="22"
            width="272"
            height="126"
            fill="none"
            stroke="#FEF3C7"
            strokeWidth="2"
          />
          <line
            x1="160"
            y1="22"
            x2="160"
            y2="148"
            stroke="#FEF3C7"
            strokeWidth="2"
          />
          <circle
            cx="160"
            cy="85"
            r="22"
            fill="#B45309"
            stroke="#FEF3C7"
            strokeWidth="2"
          />
          <rect
            x="24"
            y="57"
            width="44"
            height="56"
            fill="#92400E"
            stroke="#FEF3C7"
            strokeWidth="1.5"
          />
          <rect
            x="252"
            y="57"
            width="44"
            height="56"
            fill="#92400E"
            stroke="#FEF3C7"
            strokeWidth="1.5"
          />
          <rect
            x="72"
            y="71"
            width="176"
            height="28"
            rx="6"
            fill="#0F172A"
            fillOpacity="0.65"
          />
          <text
            x="160"
            y="89"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="1.1"
          >
            BASKETBALL COURT
          </text>
        </svg>
        <span className="text-[10px] font-bold tracking-widest text-amber-900 uppercase">
          Hardwood Arena Court · 360° Bowl · {venue}
        </span>
      </div>
    );
  }

  return (
    <div
      data-testid="venue-element-sports"
      className="flex w-full flex-col items-center gap-1.5"
    >
      <svg
        viewBox="0 0 320 170"
        className="h-36 w-full max-w-[320px] drop-shadow-sm"
        aria-hidden="true"
      >
        <rect
          x="12"
          y="12"
          width="296"
          height="146"
          rx="16"
          fill="#059669"
          stroke="#065F46"
          strokeWidth="4"
        />
        <rect
          x="24"
          y="22"
          width="272"
          height="126"
          rx="8"
          fill="none"
          stroke="#D1FAE5"
          strokeWidth="2"
        />
        <line
          x1="160"
          y1="22"
          x2="160"
          y2="148"
          stroke="#D1FAE5"
          strokeWidth="2"
        />
        <circle
          cx="160"
          cy="85"
          r="24"
          fill="none"
          stroke="#D1FAE5"
          strokeWidth="2"
        />
        <rect
          x="24"
          y="53"
          width="32"
          height="64"
          fill="none"
          stroke="#D1FAE5"
          strokeWidth="1.5"
        />
        <rect
          x="264"
          y="53"
          width="32"
          height="64"
          fill="none"
          stroke="#D1FAE5"
          strokeWidth="1.5"
        />
        <rect
          x="72"
          y="71"
          width="176"
          height="28"
          rx="6"
          fill="#0F172A"
          fillOpacity="0.65"
        />
        <text
          x="160"
          y="89"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="9.5"
          fontWeight="800"
          letterSpacing="1.1"
        >
          ARENA COURT / PITCH
        </text>
      </svg>
      <span className="text-[10px] font-bold tracking-widest text-emerald-800 uppercase">
        Center Pitch &amp; 360° Stadium Bowl · {venue}
      </span>
    </div>
  );
}
