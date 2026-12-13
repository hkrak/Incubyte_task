import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { request } from "../api";
import {
  EmptyState,
  Field,
  FormError,
  Modal,
  Pagination,
  fieldErrors,
} from "../components";
import { formatDateTime, money, toLocalDateInput } from "../format";
import { useSession } from "../session";
import { categories, type Event, type EventInput } from "../types";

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

/** Administrator table for creating, editing, deleting events, and adding seats. */
export default function AdminPage() {
  const { token } = useSession();
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [notice, setNotice] = useState("");

  const eventsQuery = useQuery({
    queryKey: ["events", "admin", offset],
    queryFn: ({ signal }) =>
      request<Event[]>(`/events?limit=${PAGE_SIZE}&offset=${offset}`, token, {
        signal,
      }),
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

  function open(next: EditorState) {
    mutation.reset();
    setNotice("");
    setEditor(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-widest text-emerald-800 uppercase">
            Administration
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
            Manage events
          </h1>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => open({ kind: "create" })}
        >
          <Plus size={16} aria-hidden="true" />
          Add event
        </button>
      </header>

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
          Loading events…
        </p>
      )}
      <FormError error={eventsQuery.error} />

      {eventsQuery.data?.length === 0 && (
        <EmptyState title="No upcoming events">
          <p>Create an event to open bookings.</p>
        </EmptyState>
      )}

      {!!eventsQuery.data?.length && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3.5">Event</th>
                <th className="px-4 py-3.5">Starts</th>
                <th className="px-4 py-3.5">Price</th>
                <th className="px-4 py-3.5">Available</th>
                <th className="px-4 py-3.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {eventsQuery.data.map((event) => (
                <tr key={event.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-900">
                      {event.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {event.event_code} · {event.venue}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                    {formatDateTime(event.starts_at)}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap font-medium">
                    {money(event.ticket_price)}
                  </td>
                  <td className="px-4 py-3.5 font-medium">
                    {event.seats_available}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
                        onClick={() => open({ kind: "edit", event })}
                        aria-label={`Edit ${event.name}`}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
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
                        <Trash2 size={14} aria-hidden="true" />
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
              <p className="text-sm text-slate-600">
                Add seats to <strong>{editor.event.name}</strong> (currently{" "}
                {editor.event.seats_available} available).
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
              <p className="text-sm text-slate-600">
                Permanently delete <strong>{editor.event.name}</strong>? Events
                with booking history cannot be deleted.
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
