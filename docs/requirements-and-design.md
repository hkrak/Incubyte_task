# Requirements & System Design

## 1. Software Development Lifecycle (SDLC) Plan

1. **Requirements Analysis**: Capture functional endpoints, business rules, roles, and UI workflows from the Event Ticket Booking System specification.
2. **System & Database Design**: Define normalized PostgreSQL entities (`users`, `events`, `bookings`), ACID transaction boundaries, row-level locking strategy, and REST API contracts.
3. **Test-Driven Development (TDD)**: Implement backend and frontend modules strictly in Red (failing tests) -> Green (minimal passing implementation) -> Refactor cycles, committed incrementally.
4. **Verification & Quality Gates**: Enforce >=90% backend statement coverage on real PostgreSQL, linting/formatting (`ruff`, `prettier`), TypeScript compilation, Vitest component tests, and production bundle build.
5. **Documentation & Packaging**: Deliver local setup instructions, architecture docs, test report, AI usage disclosure, and a verified Git repository/bundle.

## 2. Functional Requirements & Roles

| Role | Capabilities |
| --- | --- |
| Public | Register attendee account (`POST /api/auth/register`), log in (`POST /api/auth/login`) |
| Authenticated User | View profile (`GET /api/auth/me`), list upcoming events (`GET /api/events`), search/filter events (`GET /api/events/search`), book tickets (`POST /api/events/{id}/book`), view own bookings (`GET /api/bookings/me`), cancel own future booking (`POST /api/bookings/{id}/cancel`) |
| Administrator | All user actions plus create (`POST /api/events`), update (`PUT /api/events/{id}`), delete (`DELETE /api/events/{id}`), and add seats (`POST /api/events/{id}/add-seats`) |

## 3. Data Model & Constraints

- **users**: `id (UUID PK)`, `email (VARCHAR(254) UNIQUE)`, `name (VARCHAR(100))`, `password_hash`, `is_admin (BOOLEAN DEFAULT false)`, `created_at (TIMESTAMPTZ)`
- **events**: `id (UUID PK)`, `event_code (VARCHAR(40) UNIQUE)`, `name`, `venue`, `category (concert|conference|sports|theatre)`, `starts_at (TIMESTAMPTZ)`, `ticket_price (NUMERIC(12,2) >= 0)`, `seats_available (INT >= 0)`
- **bookings**: `id (UUID PK)`, `user_id (FK users.id RESTRICT)`, `event_id (FK events.id RESTRICT)`, `tickets (INT >= 1)`, `total_price (NUMERIC(20,2) >= 0)`, `booked_at (TIMESTAMPTZ)`, `status ('confirmed'|'cancelled')`

## 4. Key Engineering Decisions

- **Concurrency Control**: Inventory updates (`book`, `cancel`, `add-seats`, `update`, `delete`) lock the target `Event` row via `SELECT ... FOR UPDATE` inside a single DB transaction. Both booking and cancellation acquire `Event` before `Booking` to prevent deadlocks.
- **Monetary Precision**: Prices use `Decimal` in Python and `NUMERIC` in PostgreSQL; the frontend uses `BigInt` paise arithmetic for live totals and INR formatting.
- **Security**: Argon2id password hashing (`pwdlib`) with dummy-hash verification on missing accounts; HS256 JWT tokens with explicit issuer/audience/expiry validation; `extra="forbid"` on request schemas so `is_admin` cannot be injected during registration.

