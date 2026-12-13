import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Calendar, MapPin, X } from "lucide-react";
import { ApiError } from "./api";
import { formatDateTime } from "./format";
import type { Event } from "./types";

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
      className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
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
      {error && <span className="text-xs text-rose-700">{error}</span>}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  busy,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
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
      className="m-auto w-[min(520px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl backdrop:bg-slate-900/45"
    >
      <div className="mb-5 flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <h2 id={headingId} className="text-xl font-bold text-slate-900">
          {title}
        </h2>
        <button
          type="button"
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="flex flex-col gap-5">{children}</div>
    </dialog>
  );
}

export function EventMeta({ event }: { event: Event }) {
  return (
    <dl className="flex flex-col gap-1.5 text-sm text-slate-600">
      <div className="flex items-center gap-2">
        <Calendar
          size={15}
          className="shrink-0 text-emerald-700"
          aria-hidden="true"
        />
        <dd>{formatDateTime(event.starts_at)}</dd>
      </div>
      <div className="flex items-center gap-2">
        <MapPin
          size={15}
          className="shrink-0 text-emerald-700"
          aria-hidden="true"
        />
        <dd className="truncate">{event.venue}</dd>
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
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
      <div className="mt-2 flex flex-col items-center gap-4 text-sm text-slate-600">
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
    <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-5">
      <button
        type="button"
        className="btn-secondary"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - pageSize))}
      >
        Previous
      </button>
      <span className="text-xs font-medium text-slate-500">
        Page {Math.floor(offset / pageSize) + 1}
      </span>
      <button
        type="button"
        className="btn-secondary"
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
