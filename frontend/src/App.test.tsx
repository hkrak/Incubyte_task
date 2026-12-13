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

  it("verifies email and mobile via OTP before registering without sending is_admin", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (url.endsWith("/auth/otp/send")) {
          return jsonResponse({
            channel: body.channel,
            target:
              body.channel === "phone" ? "+919876543210" : "asha@example.com",
            expires_in_seconds: 300,
            sandbox_otp: body.channel === "email" ? "111222" : "333444",
          });
        }
        if (url.endsWith("/auth/otp/verify")) {
          return jsonResponse({
            verified: true,
            channel: body.channel,
            target:
              body.channel === "phone" ? "+919876543210" : "asha@example.com",
            verification_token:
              body.channel === "email" ? "tok-email" : "tok-phone",
          });
        }
        if (url.endsWith("/auth/register")) {
          return jsonResponse(
            {
              id: "u1",
              name: "Asha",
              email: "asha@example.com",
              phone_number: "+919876543210",
              email_verified: true,
              phone_verified: true,
              is_admin: false,
            },
            201,
          );
        }
        if (url.endsWith("/auth/login")) {
          return jsonResponse({ access_token: "tok", token_type: "bearer" });
        }
        if (url.endsWith("/auth/me")) {
          return jsonResponse({
            id: "u1",
            name: "Asha",
            email: "asha@example.com",
            phone_number: "+919876543210",
            email_verified: true,
            phone_verified: true,
            is_admin: false,
          });
        }
        return jsonResponse([]);
      });

    renderAt("/register");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Full name"), "Asha");
    await user.type(screen.getByLabelText("Email"), "asha@example.com");
    await user.type(screen.getByLabelText("Mobile number"), "9876543210");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");

    // Attempting to submit without verifying OTPs blocks locally.
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /verify both your email and mobile number via otp/i,
    );

    await user.click(screen.getByRole("button", { name: "Send Email OTP" }));
    await user.type(await screen.findByLabelText("Email OTP"), "111222");
    await user.click(screen.getByRole("button", { name: "Verify Email" }));
    expect(await screen.findByText("Email Verified")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Send Mobile OTP" }));
    await user.type(await screen.findByLabelText("Mobile OTP"), "333444");
    await user.click(screen.getByRole("button", { name: "Verify Mobile" }));
    expect(await screen.findByText("Mobile Verified")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Upcoming events" }),
      ).toBeInTheDocument(),
    );
    const registerCall = fetchSpy.mock.calls.find((c) =>
      String(c[0]).endsWith("/auth/register"),
    );
    expect(registerCall).toBeDefined();
    const sentPayload = JSON.parse(String(registerCall?.[1]?.body));
    expect(sentPayload).not.toHaveProperty("is_admin");
    expect(sentPayload.email_verification_token).toBe("tok-email");
    expect(sentPayload.phone_verification_token).toBe("tok-phone");
    expect(sentPayload.phone_number).toBe("+919876543210");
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

  it("navigates directly from Book to custom seat selection, counts selected seats, pays, and cancels", async () => {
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
    const seatMap = {
      event,
      seats: [
        { seat_code: "A1", row: "A", number: 1, status: "available" },
        { seat_code: "A2", row: "A", number: 2, status: "available" },
        { seat_code: "B5", row: "B", number: 5, status: "available" },
      ],
      active_hold: null,
    };
    const hold = {
      id: "h1",
      event_id: "e1",
      seat_codes: ["A1", "B5"],
      promo_code: null,
      status: "active",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      pricing: {
        tickets: 2,
        promo_code: null,
        base_amount: "2500.00",
        discount_amount: "0.00",
        convenience_fee: "50.00",
        gst_amount: "9.00",
        total_amount: "2559.00",
        amount_paise: 255900,
      },
      event,
    };
    const order = {
      id: "ord1",
      hold_id: "h1",
      event_id: "e1",
      provider: "razorpay_sandbox",
      gateway_order_id: "order_rzp_1",
      gateway_payment_id: null,
      amount_paise: 255900,
      currency: "INR",
      promo_code: null,
      base_amount: "2500.00",
      discount_amount: "0.00",
      convenience_fee: "50.00",
      gst_amount: "9.00",
      total_amount: "2559.00",
      status: "created",
      refund_id: null,
      booking_id: null,
    };
    const booking = {
      id: "b1",
      user_id: "u1",
      event_id: "e1",
      tickets: 2,
      total_price: "2559.00",
      seat_codes: ["A1", "B5"],
      qr_token: "EP-123456",
      booked_at: new Date().toISOString(),
      status: "confirmed",
      event,
    };
    let cancelled = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return jsonResponse({ access_token: "tok", token_type: "bearer" });
      }
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Guest",
          email: "g@example.com",
          is_admin: false,
        });
      }
      if (url.includes("/events?")) {
        return jsonResponse([event]);
      }
      if (url.endsWith("/events/e1/seats")) {
        return jsonResponse(seatMap);
      }
      if (url.endsWith("/events/e1/holds")) {
        return jsonResponse(hold, 201);
      }
      if (url.endsWith("/holds/h1")) {
        return jsonResponse(hold);
      }
      if (url.endsWith("/holds/h1/payment-order")) {
        return jsonResponse(order, 201);
      }
      if (url.endsWith("/payments/orders/ord1/sandbox-complete")) {
        return jsonResponse({
          status: "captured",
          booking_id: "b1",
          qr_token: "EP-123456",
          refund_id: null,
          notification_count: 1,
        });
      }
      if (url.includes("/bookings/me")) {
        return jsonResponse([
          cancelled ? { ...booking, status: "cancelled" } : booking,
        ]);
      }
      if (url.endsWith("/bookings/b1/cancel") && init?.method === "POST") {
        cancelled = true;
        return jsonResponse({ ...booking, status: "cancelled" });
      }
      return jsonResponse([]);
    });

    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "g@example.com");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    // Clicking Book goes directly to the custom seat selection page (no modal)
    await user.click(await screen.findByRole("button", { name: "Book" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Seat A1" }));
    await user.click(screen.getByRole("button", { name: "Seat B5" }));
    expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
      "2 seats: A1, B5",
    );
    expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
      "₹2,559.00",
    );

    await user.click(screen.getByRole("button", { name: "Proceed to Pay" }));
    await user.click(
      await screen.findByRole("button", { name: "Proceed to Pay" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Simulate Payment Success" }),
    );

    expect(await screen.findByText("Riverfront Jazz")).toBeInTheDocument();
    expect(screen.getByText("A1, B5")).toBeInTheDocument();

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

  it("supports quick category tabs and booking status filters", async () => {
    const concert = {
      id: "e1",
      event_code: "JAZZ-1",
      name: "Riverfront Jazz",
      venue: "City Hall",
      category: "concert",
      starts_at: futureIso,
      ticket_price: "1250.00",
      seats_available: 12,
    };
    const confirmedBooking = {
      id: "b1",
      user_id: "u1",
      event_id: "e1",
      tickets: 2,
      total_price: "2500.00",
      booked_at: new Date().toISOString(),
      status: "confirmed",
      event: concert,
    };
    const cancelledBooking = {
      ...confirmedBooking,
      id: "b2",
      status: "cancelled",
    };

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
      .mockResolvedValueOnce(jsonResponse([concert]))
      .mockResolvedValueOnce(jsonResponse([concert]))
      .mockResolvedValueOnce(
        jsonResponse([confirmedBooking, cancelledBooking]),
      );

    renderAt("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), "g@example.com");
    await user.type(screen.getByLabelText("Password"), "strong-password-123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await user.click(await screen.findByRole("button", { name: "concert" }));
    await waitFor(() =>
      expect(fetchSpy.mock.calls.at(-1)?.[0]).toContain("category=concert"),
    );

    await user.click(screen.getByRole("link", { name: "My Bookings" }));
    expect(
      await screen.findByRole("button", { name: "Confirmed (1)" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancelled (1)" }));
    expect(screen.getByText(/Ref b2/i)).toBeInTheDocument();
  });

  it("restores session from localStorage on page reload and redirects only when token is invalid", async () => {
    window.localStorage.setItem("eventpulse.auth.token", "persisted-tok");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        }),
      )
      .mockResolvedValueOnce(jsonResponse([]));

    renderAt("/bookings");

    expect(
      await screen.findByRole("heading", { name: "My bookings" }),
    ).toBeInTheDocument();

    vi.restoreAllMocks();
    window.localStorage.setItem("eventpulse.auth.token", "expired-tok");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid token" }, 401),
    );

    renderAt("/bookings");

    expect(
      await screen.findByRole("heading", { name: /log in/i }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem("eventpulse.auth.token")).toBeNull();
  });

  it("supports seat map zoom, promo fee/GST math, hold locking, and dropped payment retry", async () => {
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
    const seatMap = {
      event,
      seats: [
        { seat_code: "A1", row: "A", number: 1, status: "available" },
        { seat_code: "A2", row: "A", number: 2, status: "available" },
        { seat_code: "A3", row: "A", number: 3, status: "held" },
      ],
      active_hold: null,
    };
    const hold = {
      id: "h1",
      event_id: "e1",
      seat_codes: ["A1", "A2"],
      promo_code: "EXPRESS10",
      status: "active",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      pricing: {
        tickets: 2,
        promo_code: "EXPRESS10",
        base_amount: "2500.00",
        discount_amount: "250.00",
        convenience_fee: "50.00",
        gst_amount: "9.00",
        total_amount: "2309.00",
        amount_paise: 230900,
      },
      event,
    };
    const order = {
      id: "ord1",
      hold_id: "h1",
      event_id: "e1",
      provider: "razorpay_sandbox",
      gateway_order_id: "order_rzp_123",
      gateway_payment_id: null,
      amount_paise: 230900,
      currency: "INR",
      promo_code: "EXPRESS10",
      base_amount: "2500.00",
      discount_amount: "250.00",
      convenience_fee: "50.00",
      gst_amount: "9.00",
      total_amount: "2309.00",
      status: "created",
      refund_id: null,
      booking_id: null,
    };

    window.localStorage.setItem("eventpulse.auth.token", "tok");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        });
      }
      if (url.endsWith("/events/e1/seats")) {
        return jsonResponse(seatMap);
      }
      if (url.endsWith("/events/e1/holds")) {
        return jsonResponse(hold, 201);
      }
      if (url.endsWith("/holds/h1")) {
        return jsonResponse(hold);
      }
      if (url.endsWith("/holds/h1/payment-order")) {
        return jsonResponse(order, 201);
      }
      if (url.endsWith("/payments/orders/ord1/drop")) {
        return jsonResponse({ ...order, status: "dropped" });
      }
      return jsonResponse({});
    });

    renderAt("/events/e1/checkout");

    await screen.findByRole("button", { name: "Seat A1" });
    expect(screen.getByRole("button", { name: "Seat A3" })).toBeDisabled();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("120%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Seat A1" }));
    await user.click(screen.getByRole("button", { name: "Seat A2" }));
    await user.type(screen.getByLabelText(/promo code/i), "EXPRESS10");
    await user.click(screen.getByRole("button", { name: "Apply Promo" }));

    expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
      "₹2,309.00",
    );

    await user.click(screen.getByRole("button", { name: "Proceed to Pay" }));
    expect(
      await screen.findByRole("heading", { name: /Payment Gateway/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Proceed to Pay" }));
    await user.click(
      await screen.findByRole("button", {
        name: "Drop UPI / Cancel Payment",
      }),
    );

    expect(
      await screen.findByRole("button", { name: "Retry Payment" }),
    ).toBeInTheDocument();
  });

  it("renders offline cached QR passes in Airplane Mode", async () => {
    const cachedBooking = {
      id: "b1",
      user_id: "u1",
      event_id: "e1",
      tickets: 2,
      total_price: "2309.00",
      seat_codes: ["A1", "A2"],
      qr_token: "EP-OFFLINE123",
      booked_at: new Date().toISOString(),
      status: "confirmed",
      event: {
        id: "e1",
        event_code: "JAZZ-1",
        name: "Riverfront Jazz",
        venue: "City Hall",
        category: "concert",
        starts_at: futureIso,
        ticket_price: "1250.00",
        seats_available: 10,
      },
    };

    window.localStorage.setItem("eventpulse.auth.token", "tok");
    window.localStorage.setItem(
      "eventpulse.offline.bookings.u1",
      JSON.stringify([cachedBooking]),
    );

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        });
      }
      throw new TypeError("Network offline");
    });

    renderAt("/bookings");

    expect(await screen.findByText(/Offline Mode/i)).toBeInTheDocument();
    expect(screen.getByText(/QR EP-OFFLINE123/i)).toBeInTheDocument();
    expect(screen.getByText("A1, A2")).toBeInTheDocument();
  });

  it("validates gate QR scans once (VALID) and flags repeat scans (ALREADY SCANNED)", async () => {
    window.localStorage.setItem("eventpulse.auth.token", "tok");
    let scanCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Admin",
          email: "admin@example.com",
          is_admin: true,
        });
      }
      if (url.includes("/events?")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/bookings/scan")) {
        scanCalls += 1;
        return jsonResponse({
          scan_status: scanCalls === 1 ? "VALID" : "ALREADY_SCANNED",
          booking_id: "b1",
          event_name: "Riverfront Jazz",
          attendee_name: "Asha",
          tickets: 2,
          seat_codes: ["A1", "A2"],
          checked_in_at: new Date().toISOString(),
        });
      }
      return jsonResponse([]);
    });

    renderAt("/admin");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("QR token"), "EP-OFFLINE123");
    await user.click(screen.getByRole("button", { name: "Verify QR" }));
    expect(await screen.findByRole("status")).toHaveTextContent("VALID");

    await user.click(screen.getByRole("button", { name: "Verify QR" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "ALREADY SCANNED",
    );
  });

  it("renders category-specific stage/arena elements and lets users pick/remove specific seats", async () => {
    const categoriesToVerify = [
      {
        category: "theatre",
        testId: "venue-element-theatre",
        tier: "Dress Circle (Front)",
      },
      {
        category: "concert",
        testId: "venue-element-concert",
        tier: "Fan Pit (Front)",
      },
      {
        category: "conference",
        testId: "venue-element-conference",
        tier: "Executive Front",
      },
      {
        category: "sports",
        testId: "venue-element-sports",
        tier: /Courtside \/ Dugout/,
      },
    ] as const;

    window.localStorage.setItem("eventpulse.auth.token", "tok");
    let currentCategory: (typeof categoriesToVerify)[number]["category"] =
      "theatre";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        });
      }
      if (url.includes("/seats")) {
        return jsonResponse({
          event: {
            id: `e-${currentCategory}`,
            event_code: "EVT-1",
            name: `${currentCategory} Live`,
            venue: "Main Venue",
            category: currentCategory,
            starts_at: futureIso,
            ticket_price: "850.00",
            seats_available: 16,
          },
          seats: [
            { seat_code: "A1", row: "A", number: 1, status: "available" },
            { seat_code: "A2", row: "A", number: 2, status: "available" },
            { seat_code: "B5", row: "B", number: 5, status: "available" },
          ],
          active_hold: null,
        });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    for (const item of categoriesToVerify) {
      currentCategory = item.category;
      const { unmount } = renderAt(`/events/e-${item.category}/checkout`);
      expect(await screen.findByTestId(item.testId)).toBeInTheDocument();
      expect(screen.getByText(item.tier)).toBeInTheDocument();

      if (item.category === "theatre") {
        await user.click(screen.getByRole("button", { name: "Seat A1" }));
        await user.click(screen.getByRole("button", { name: "Seat B5" }));
        expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
          "2 seats: A1, B5",
        );
        await user.click(
          screen.getByRole("button", { name: "Remove seat A1" }),
        );
        expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
          "1 seat: B5",
        );
      }
      unmount();
    }
  });

  it("shows 2-minute reservation timer and prompts re-selection when expired", async () => {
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
    const expiredHold = {
      id: "h-exp",
      event_id: "e1",
      seat_codes: ["A1"],
      promo_code: null,
      status: "expired",
      expires_at: new Date(Date.now() - 1000).toISOString(),
      pricing: {
        tickets: 1,
        promo_code: null,
        base_amount: "1250.00",
        discount_amount: "0.00",
        convenience_fee: "25.00",
        gst_amount: "4.50",
        total_amount: "1279.50",
        amount_paise: 127950,
      },
      event,
    };

    window.localStorage.setItem("eventpulse.auth.token", "tok");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        });
      }
      if (url.endsWith("/holds/h-exp")) {
        return jsonResponse(expiredHold);
      }
      return jsonResponse({});
    });

    renderAt("/events/e1/payment?hold=h-exp");

    expect(
      await screen.findByText(/2-minute seat reservation expired/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Re-select seats" }),
    ).toBeInTheDocument();
  });

  it("renders 4-stand 360-degree stadium seating around sport-specific court/pitch", async () => {
    window.localStorage.setItem("eventpulse.auth.token", "tok");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          id: "u1",
          name: "Asha",
          email: "asha@example.com",
          is_admin: false,
        });
      }
      if (url.includes("/seats")) {
        return jsonResponse({
          event: {
            id: "e-badminton",
            event_code: "PLAY-1",
            name: "Sunday Badminton Open",
            venue: "Eastside Courts, Pune",
            category: "sports",
            starts_at: futureIso,
            ticket_price: "450.00",
            seats_available: 32,
          },
          seats: [
            { seat_code: "A1", row: "A", number: 1, status: "available" },
            { seat_code: "B1", row: "B", number: 1, status: "available" },
            { seat_code: "C1", row: "C", number: 1, status: "available" },
            { seat_code: "D1", row: "D", number: 1, status: "available" },
          ],
          active_hold: null,
        });
      }
      return jsonResponse({});
    });

    renderAt("/events/e-badminton/checkout");

    expect(
      await screen.findByTestId("sports-stadium-bowl"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("venue-element-sports")).toHaveTextContent(
      /BADMINTON COURT/i,
    );
    expect(screen.getByText(/North Stand/i)).toBeInTheDocument();
    expect(screen.getByText("West Stand")).toBeInTheDocument();
    expect(screen.getByText("East Stand")).toBeInTheDocument();
    expect(screen.getByText("South Stand")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Seat C1" }));
    await user.click(screen.getByRole("button", { name: "Seat D1" }));
    expect(screen.getByTestId("sticky-checkout-bar")).toHaveTextContent(
      "2 seats: C1, D1",
    );
  });

  it("registers an event owner via OTP and allows registering their own event", async () => {
    const ownerEvent = {
      id: "e-own-1",
      event_code: "HOST-101",
      name: "Owner Showcase Night",
      venue: "City Hall",
      category: "concert",
      starts_at: futureIso,
      ticket_price: "950.00",
      seats_available: 60,
      owner_id: "o1",
    };
    let created = false;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (url.endsWith("/auth/otp/send")) {
          return jsonResponse({
            channel: body.channel,
            target:
              body.channel === "phone" ? "+919876543211" : "host@example.com",
            expires_in_seconds: 300,
            sandbox_otp: body.channel === "email" ? "222333" : "444555",
          });
        }
        if (url.endsWith("/auth/otp/verify")) {
          return jsonResponse({
            verified: true,
            channel: body.channel,
            target:
              body.channel === "phone" ? "+919876543211" : "host@example.com",
            verification_token:
              body.channel === "email" ? "tok-e-own" : "tok-p-own",
          });
        }
        if (url.endsWith("/auth/register-owner")) {
          return jsonResponse(
            {
              id: "o1",
              name: "Host Admin",
              email: "host@example.com",
              phone_number: "+919876543211",
              email_verified: true,
              phone_verified: true,
              is_admin: false,
              is_owner: true,
              organization_name: "Riverfront Productions",
            },
            201,
          );
        }
        if (url.endsWith("/auth/login")) {
          return jsonResponse({
            access_token: "own-tok",
            token_type: "bearer",
          });
        }
        if (url.endsWith("/auth/me")) {
          return jsonResponse({
            id: "o1",
            name: "Host Admin",
            email: "host@example.com",
            is_admin: false,
            is_owner: true,
            organization_name: "Riverfront Productions",
          });
        }
        if (url.includes("/events/mine")) {
          return jsonResponse(created ? [ownerEvent] : []);
        }
        if (url.endsWith("/events") && init?.method === "POST") {
          created = true;
          return jsonResponse(ownerEvent, 201);
        }
        return jsonResponse([]);
      });

    renderAt("/register");
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Event Owner (Host Events)" }),
    );
    await user.type(
      screen.getByLabelText("Organization / Host name"),
      "Riverfront Productions",
    );
    await user.type(screen.getByLabelText("Full name"), "Host Admin");
    await user.type(screen.getByLabelText("Email"), "host@example.com");
    await user.click(screen.getByRole("button", { name: "Send Email OTP" }));
    await user.type(await screen.findByLabelText("Email OTP"), "222333");
    await user.click(screen.getByRole("button", { name: "Verify Email" }));

    await user.type(screen.getByLabelText("Mobile number"), "9876543211");
    await user.click(screen.getByRole("button", { name: "Send Mobile OTP" }));
    await user.type(await screen.findByLabelText("Mobile OTP"), "444555");
    await user.click(screen.getByRole("button", { name: "Verify Mobile" }));

    await user.type(screen.getByLabelText("Password"), "strong-owner-pw-123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByRole("heading", { name: "Host & manage events" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Event Owner Studio · Riverfront Productions/i),
    ).toBeInTheDocument();

    const ownerRegCall = fetchSpy.mock.calls.find((c) =>
      String(c[0]).endsWith("/auth/register-owner"),
    );
    expect(ownerRegCall).toBeDefined();
    expect(JSON.parse(String(ownerRegCall?.[1]?.body))).not.toHaveProperty(
      "is_admin",
    );

    await user.click(screen.getByRole("button", { name: "Register event" }));
    await user.type(
      screen.getByLabelText("Event name"),
      "Owner Showcase Night",
    );
    await user.type(screen.getByLabelText("Event code"), "HOST-101");
    await user.type(screen.getByLabelText("Venue"), "City Hall");
    await user.type(screen.getByLabelText("Date and time"), "2027-07-01T19:00");
    await user.type(screen.getByLabelText("Ticket price (INR)"), "950.00");
    await user.type(screen.getByLabelText("Seats available"), "60");
    await user.click(screen.getByRole("button", { name: "Create event" }));

    expect(await screen.findByText("Owner Showcase Night")).toBeInTheDocument();
  });
});
