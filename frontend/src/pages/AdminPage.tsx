import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Pencil,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { request } from "../api";
import {
  CategoryBadge,
  EmptyState,
  Field,
  FormError,
  Modal,
  Pagination,
  fieldErrors,
} from "../components";
import { formatDateTime, money, toLocalDateInput } from "../format";
import { useSession } from "../session";
import {
  categories,
  type Event,
  type EventInput,
  type ScanResult,
} from "../types";

type EditorState =
  { kind: "create" } | { kind: "edit" | "seats" | "delete"; event: Event };

const PAGE_SIZE = 12;

function EventForm({
  event,
  onSubmit,
  pending,
  error,
}: {
  event?: Event;
  onSubmit: (payload: EventInput) => void;
  pending: boolean;
  error: unknown;
}) {
  const errors = fieldErrors(error);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = new FormData(e.currentTarget);
    onSubmit({
      name: String(raw.get("name")).trim(),
      event_code: String(raw.get("event_code")).trim(),
      venue: String(raw.get("venue")).trim(),
      category: String(raw.get("category")) as EventInput["category"],
      starts_at: new Date(String(raw.get("starts_at"))).toISOString(),
      ticket_price: String(raw.get("ticket_price")),
      seats_available: Number(raw.get("seats_available")),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Field
        label="Event name"
        name="name"
        required
        maxLength={160}
        defaultValue={event?.name}
        error={errors.name}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Event code"
          name="event_code"
          required
          maxLength={40}
          defaultValue={event?.event_code}
          error={errors.event_code}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-category">Category</label>
          <select
            id="admin-category"
            name="category"
            required
            defaultValue={event?.category ?? "concert"}
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat[0].toUpperCase() + cat.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Field
        label="Venue"
        name="venue"
        required
        maxLength={200}
        defaultValue={event?.venue}
        error={errors.venue}
      />
      <Field
        label="Date and time"
        name="starts_at"
        type="datetime-local"
        required
        defaultValue={event ? toLocalDateInput(event.starts_at) : undefined}
        error={errors.starts_at}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Ticket price (INR)"
          name="ticket_price"
          type="number"
          min={0}
          step="0.01"
          required
          defaultValue={event?.ticket_price}
          error={errors.ticket_price}
        />
        <Field
          label="Seats available"
          name="seats_available"
          type="number"
          min={0}
          max={1_000_000}
          step={1}
          required
          defaultValue={event?.seats_available}
          error={errors.seats_available}
        />
      </div>
      <FormError error={error} />
      <button className="btn-primary w-full" disabled={pending}>
        {pending ? "Saving…" : event ? "Save changes" : "Create event"}
      </button>
    </form>
  );
}

/** Material Design 3 owner and administrator studio for registering events, seats, and QR check-in. */
export default function AdminPage({
  mode = "admin",
}: {
  mode?: "admin" | "owner";
}) {
  const { user, token } = useSession();
  const isOwnerMode = mode === "owner";
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [notice, setNotice] = useState("");
  const [qrInput, setQrInput] = useState("");

  const eventsQuery = useQuery({
    queryKey: ["events", mode, offset],
    queryFn: ({ signal }) =>
      request<Event[]>(
        `${isOwnerMode ? "/events/mine" : "/events"}?limit=${PAGE_SIZE}&offset=${offset}`,
        token,
        { signal },
      ),
  });

  const mutation = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: unknown;
    }) =>
      request(path, token, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["bookings"] }),
      ]);
      setNotice(
        editor?.kind === "delete"
          ? "Event deleted."
          : editor?.kind === "seats"
            ? "Seats added."
            : "Event saved.",
      );
      setEditor(null);
    },
  });

  const scanMutation = useMutation({
    mutationFn: (qr_token: string) =>
      request<ScanResult>("/bookings/scan", token, {
        method: "POST",
        body: JSON.stringify({ qr_token }),
      }),
  });

  const totalSeats = useMemo(
    () =>
      (eventsQuery.data ?? []).reduce((sum, e) => sum + e.seats_available, 0),
    [eventsQuery.data],
  );

  function open(next: EditorState) {
    mutation.reset();
    setNotice("");
    setEditor(next);
  }

  return (
    <div className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 lg:px-10">
      {/* M3 Ocean Gradient Studio Hero Card */}
      <section className="rounded-[28px] bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#0F766E] p-6 text-white shadow-md sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#99F6E4]/20 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-[#99F6E4] uppercase ring-1 ring-[#99F6E4]/30">
              <ShieldCheck size={12} aria-hidden="true" />
              {isOwnerMode
                ? `Event Owner Studio · ${user?.organization_name ?? "Host"}`
                : "Administration"}
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">
              {isOwnerMode ? "Host & manage events" : "Manage events"}
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              {isOwnerMode
                ? "Register your own events, manage seat capacity, and verify attendee QR passes."
                : "Publish upcoming listings, update schedules, and expand seat inventory in real time."}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#1E3A8A] shadow-xs transition hover:bg-[#EFF6FF]"
            onClick={() => open({ kind: "create" })}
          >
            <Plus size={16} aria-hidden="true" />
            {isOwnerMode ? "Register event" : "Add event"}
          </button>
        </div>
      </section>

      {/* M3 Surface Container Metric Cards */}
      {!!eventsQuery.data?.length && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-[24px] border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
            <div className="text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
              Listed on page
            </div>
            <div className="mt-1 text-2xl font-bold text-[#2563EB]">
              {eventsQuery.data.length}
            </div>
          </div>
          <div className="rounded-[24px] border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
            <div className="text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
              Available seats
            </div>
            <div className="mt-1 flex items-center gap-2 text-2xl font-bold text-[#059669]">
              <Users size={18} aria-hidden="true" />
              {totalSeats}
            </div>
          </div>
          <div className="rounded-[24px] border border-[#E2E8F0] bg-white px-5 py-4 shadow-2xs">
            <div className="text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
              Sold out listings
            </div>
            <div className="mt-1 text-2xl font-bold text-[#EA580C]">
              {eventsQuery.data.filter((e) => e.seats_available === 0).length}
            </div>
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

      {eventsQuery.isPending && (
        <p
          role="status"
          className="rounded-[24px] border border-[#E2E8F0] bg-white py-12 text-center text-sm font-medium text-[#475569]"
        >
          Loading events…
        </p>
      )}
      <FormError error={eventsQuery.error} />

      {eventsQuery.data?.length === 0 && (
        <EmptyState
          title={
            isOwnerMode ? "No registered events yet" : "No upcoming events"
          }
        >
          <p>
            {isOwnerMode
              ? "Register your first event to open ticket bookings."
              : "Create an event to open bookings."}
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => open({ kind: "create" })}
          >
            <Plus size={16} aria-hidden="true" />
            {isOwnerMode ? "Register first event" : "Create first event"}
          </button>
        </EmptyState>
      )}

      {/* M3 Data Table Surface */}
      {!!eventsQuery.data?.length && (
        <div className="overflow-x-auto rounded-[24px] border border-[#E2E8F0] bg-white shadow-xs">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F1F5F9] text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
              <tr>
                <th className="px-5 py-3.5">Event</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5">Starts</th>
                <th className="px-5 py-3.5">Price</th>
                <th className="px-5 py-3.5">Available</th>
                <th className="px-5 py-3.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {eventsQuery.data.map((event) => (
                <tr key={event.id} className="transition hover:bg-[#F8FAFC]">
                  <td className="px-5 py-4">
                    <div className="font-semibold text-[#0F172A]">
                      {event.name}
                    </div>
                    <div className="mt-0.5 text-xs text-[#475569]">
                      <span className="font-mono font-semibold text-[#2563EB]">
                        {event.event_code}
                      </span>{" "}
                      · {event.venue}
                    </div>
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap">
                    <CategoryBadge category={event.category} />
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap text-[#475569]">
                    {formatDateTime(event.starts_at)}
                  </td>
                  <td className="tabular-price px-5 py-4 font-bold whitespace-nowrap text-[#EA580C]">
                    {money(event.ticket_price)}
                  </td>
                  <td className="px-5 py-4">
                    <span
                      className={`inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold ${
                        event.seats_available === 0
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {event.seats_available}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
                        onClick={() => open({ kind: "edit", event })}
                        aria-label={`Edit ${event.name}`}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn-tonal min-h-9 px-3 py-1.5 text-xs"
                        onClick={() => open({ kind: "seats", event })}
                      >
                        Add seats
                      </button>
                      <button
                        type="button"
                        className="btn-danger min-h-9 px-3 py-1.5 text-xs"
                        onClick={() => open({ kind: "delete", event })}
                        aria-label={`Delete ${event.name}`}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        offset={offset}
        count={eventsQuery.data?.length ?? 0}
        pageSize={PAGE_SIZE}
        onChange={setOffset}
      />

      {/* M3 Gate QR Scanner Validation */}
      <section className="rounded-[28px] border border-[#E2E8F0] bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-[#0F172A]">
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#DBEAFE] text-[#1E3A8A]">
                <QrCode size={16} aria-hidden="true" />
              </span>
              Gate QR Scanner
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Validate attendee QR tokens at entry. First scan checks in as
              VALID; repeat scans flag ALREADY SCANNED.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (qrInput.trim()) scanMutation.mutate(qrInput.trim());
          }}
          className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="flex-1">
            <Field
              label="QR token"
              name="qr_token"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="EP-1A2B3C4D5E6F"
              required
            />
          </div>
          <button
            type="submit"
            disabled={scanMutation.isPending}
            className="btn-primary sm:min-w-[140px]"
          >
            {scanMutation.isPending ? "Scanning…" : "Verify QR"}
          </button>
        </form>

        <div className="mt-4">
          <FormError error={scanMutation.error} />
          {scanMutation.data && (
            <div
              role="status"
              className={`rounded-2xl border p-4 text-sm ${
                scanMutation.data.scan_status === "VALID"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : scanMutation.data.scan_status === "ALREADY_SCANNED"
                    ? "border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]"
                    : "border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-base font-bold">
                  {scanMutation.data.scan_status === "ALREADY_SCANNED"
                    ? "ALREADY SCANNED"
                    : scanMutation.data.scan_status}
                </strong>
                <span className="font-mono text-xs font-medium">
                  {scanMutation.data.event_name}
                </span>
              </div>
              <p className="mt-1 text-xs">
                Attendee: <strong>{scanMutation.data.attendee_name}</strong> ·
                Tickets: {scanMutation.data.tickets}
                {scanMutation.data.seat_codes.length > 0 &&
                  ` · Seats: ${scanMutation.data.seat_codes.join(", ")}`}
              </p>
            </div>
          )}
        </div>
      </section>

      {editor && (
        <Modal
          title={
            editor.kind === "create"
              ? "Add event"
              : editor.kind === "edit"
                ? "Edit event"
                : editor.kind === "seats"
                  ? "Add seats"
                  : "Delete event"
          }
          onClose={() => setEditor(null)}
          busy={mutation.isPending}
        >
          {editor.kind === "create" && (
            <EventForm
              pending={mutation.isPending}
              error={mutation.error}
              onSubmit={(body) =>
                mutation.mutate({ path: "/events", method: "POST", body })
              }
            />
          )}
          {editor.kind === "edit" && (
            <EventForm
              event={editor.event}
              pending={mutation.isPending}
              error={mutation.error}
              onSubmit={(body) =>
                mutation.mutate({
                  path: `/events/${editor.event.id}`,
                  method: "PUT",
                  body,
                })
              }
            />
          )}
          {editor.kind === "seats" && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const seats = Number(
                  new FormData(e.currentTarget).get("seats"),
                );
                mutation.mutate({
                  path: `/events/${editor.event.id}/add-seats`,
                  method: "POST",
                  body: { seats },
                });
              }}
            >
              <p className="text-sm text-[#475569]">
                Add seats to{" "}
                <strong className="text-[#0F172A]">{editor.event.name}</strong>{" "}
                (currently {editor.event.seats_available} available).
              </p>
              <Field
                label="Seats to add"
                name="seats"
                type="number"
                min={1}
                max={1_000_000}
                step={1}
                required
                defaultValue="10"
              />
              <FormError error={mutation.error} />
              <button
                className="btn-primary w-full"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? "Adding…" : "Add seats"}
              </button>
            </form>
          )}
          {editor.kind === "delete" && (
            <>
              <p className="text-sm leading-relaxed text-[#475569]">
                Permanently delete{" "}
                <strong className="text-[#0F172A]">{editor.event.name}</strong>?
                Events with booking history cannot be deleted.
              </p>
              <FormError error={mutation.error} />
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={mutation.isPending}
                  onClick={() => setEditor(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={mutation.isPending}
                  onClick={() =>
                    mutation.mutate({
                      path: `/events/${editor.event.id}`,
                      method: "DELETE",
                    })
                  }
                >
                  {mutation.isPending ? "Deleting…" : "Delete event"}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
