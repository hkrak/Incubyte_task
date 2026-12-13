import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import App from "./App";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const futureIso = new Date(Date.now() + 86400_000 * 5).toISOString();
const pastIso = new Date(Date.now() - 86400_000).toISOString();

describe("Event Ticket Booking SPA", () => {
  it("shows server error on failed login and remains on login page", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Incorrect email or password" }, 401),
    );
    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "guest@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Incorrect email or password",
    );
    expect(
      screen.getByRole("heading", { name: /log in/i }),
    ).toBeInTheDocument();
  });

  it("registers without sending is_admin", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: "u1",
            name: "Asha",
            email: "asha@example.com",
            is_admin: false,
          },
          201,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "tok", token_type: "bearer" }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        }),
      )
      .mockResolvedValueOnce(jsonResponse([]));

    renderAt("/register");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Full name"), "Asha");
    await user.type(screen.getByLabelText("Email"), "asha@example.com");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Upcoming events" }),
      ).toBeInTheDocument(),
    );
    const registerCall = fetchSpy.mock.calls[0];
    expect(registerCall[0]).toBe("/api/auth/register");
    expect(JSON.parse(String(registerCall[1]?.body))).not.toHaveProperty(
      "is_admin",
    );
  });

  it("displays upcoming events, supports search, and hides admin navigation for attendees", async () => {
    const events = [
      {
        id: "e1",
        event_code: "JAZZ-1",
        name: "Riverfront Jazz",
        venue: "City Hall",
        category: "concert",
        starts_at: futureIso,
        ticket_price: "1250.00",
        seats_available: 12,
      },
      {
        id: "e2",
        event_code: "SOLD-1",
        name: "Sold Out Expo",
        venue: "Expo Center",
        category: "conference",
        starts_at: futureIso,
        ticket_price: "500.00",
        seats_available: 0,
      },
      {
        id: "e3",
        event_code: "OLD-1",
        name: "Started Match",
        venue: "Arena",
        category: "sports",
        starts_at: pastIso,
        ticket_price: "300.00",
        seats_available: 10,
      },
    ];

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "tok", token_type: "bearer" }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "u1",
          name: "Guest",
          email: "g@example.com",
          is_admin: false,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(events))
      .mockResolvedValueOnce(jsonResponse([events[0]]));

    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "g@example.com");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByText("Riverfront Jazz")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Manage events" }),
    ).not.toBeInTheDocument();

    // Sold out and started events must have disabled Book buttons.
    const bookButtons = screen.getAllByRole("button", {
      name: /book|sold out|started/i,
    });
    expect(bookButtons[0]).toBeEnabled();
    expect(bookButtons[1]).toBeDisabled();
    expect(bookButtons[2]).toBeDisabled();

    await user.type(screen.getByLabelText("Search name"), "Jazz");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() =>
      expect(fetchSpy.mock.calls.at(-1)?.[0]).toContain("/events/search?"),
    );
  });

  it("books selected tickets and cancels a booking after confirmation", async () => {
    const event = {
      id: "e1",
      event_code: "JAZZ-1",
      name: "Riverfront Jazz",
      venue: "City Hall",
      category: "concert",
      starts_at: futureIso,
      ticket_price: "1250.00",
      seats_available: 12,
    };
    const booking = {
      id: "b1",
      user_id: "u1",
      event_id: "e1",
      tickets: 2,
      total_price: "2500.00",
      booked_at: new Date().toISOString(),
      status: "confirmed",
      event,
    };

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "tok", token_type: "bearer" }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "u1",
          name: "Guest",
          email: "g@example.com",
          is_admin: false,
        }),
      )
      .mockResolvedValueOnce(jsonResponse([event]))
      .mockResolvedValueOnce(jsonResponse(booking, 201))
      .mockResolvedValueOnce(jsonResponse([{ ...event, seats_available: 10 }]))
      .mockResolvedValueOnce(jsonResponse([booking]))
      .mockResolvedValueOnce(jsonResponse({ ...booking, status: "cancelled" }))
      .mockResolvedValueOnce(
        jsonResponse([{ ...booking, status: "cancelled" }]),
      )
      .mockResolvedValueOnce(jsonResponse([event]));

    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "g@example.com");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await user.click(await screen.findByRole("button", { name: "Book" }));
    const qtyInput = screen.getByLabelText("Number of tickets");
    await user.clear(qtyInput);
    await user.type(qtyInput, "2");
    expect(screen.getByRole("dialog")).toHaveTextContent("₹2,500.00");
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/confirmed/i);

    await user.click(screen.getByRole("link", { name: "My Bookings" }));
    expect(await screen.findByText("Riverfront Jazz")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/cancelled/i);
  });

  it("shows admin navigation and allows creating an event", async () => {
    const created = {
      id: "e2",
      event_code: "CONF-2027",
      name: "Systems Summit",
      venue: "Main Auditorium",
      category: "conference",
      starts_at: futureIso,
      ticket_price: "1500.00",
      seats_available: 40,
    };

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "admin-tok", token_type: "bearer" }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "a1",
          name: "Admin",
          email: "admin@example.com",
          is_admin: true,
        }),
      )
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse(created, 201))
      .mockResolvedValueOnce(jsonResponse([created]))
      .mockResolvedValueOnce(jsonResponse([]));

    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "admin@example.com");
    await user.type(screen.getByLabelText("Password"), "admin-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await user.click(
      await screen.findByRole("link", { name: "Manage events" }),
    );
    await user.click(await screen.findByRole("button", { name: "Add event" }));
    await user.type(screen.getByLabelText("Event name"), "Systems Summit");
    await user.type(screen.getByLabelText("Event code"), "CONF-2027");
    await user.type(screen.getByLabelText("Venue"), "Main Auditorium");
    await user.type(screen.getByLabelText("Date and time"), "2027-06-15T18:00");
    await user.type(screen.getByLabelText("Ticket price (INR)"), "1500.00");
    await user.type(screen.getByLabelText("Seats available"), "40");
    await user.click(screen.getByRole("button", { name: "Create event" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Event saved.");
    expect(await screen.findByText("Systems Summit")).toBeInTheDocument();
  });
});
