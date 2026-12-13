# EventPulse — Event Ticket Booking System

A full-stack Event Ticket Booking System built following the Software Development Lifecycle (SDLC) and strict Test-Driven Development (TDD: Red -> Green -> Refactor). Attendees can register, log in, search and filter upcoming events, book tickets with real-time seat inventory updates, and cancel confirmed bookings before an event starts. Administrators can create, edit, and delete unbooked events and add seat capacity.

## Tech Stack

- **Backend:** Python 3.13, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 17, Argon2 (`pwdlib`), PyJWT
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, React Router 7, TanStack Query 5, Lucide Icons
- **Testing & Quality:** `pytest` + `pytest-cov` (against real PostgreSQL), `ruff`, `vitest`, `@testing-library/react`, `prettier`

## Local Setup & Run Instructions

### Prerequisites

- Python 3.12+ and [uv](https://docs.astral.sh/uv/)
- Node.js 22+ and `npm`
- PostgreSQL 17 running locally on `localhost:5432`

### 1. Database & Environment Configuration

Create the PostgreSQL role and databases (`event_booking` and `event_booking_test`):

```sh
psql -d postgres -c "CREATE ROLE tickets WITH LOGIN PASSWORD 'tickets';"
psql -d postgres -c "CREATE DATABASE event_booking OWNER tickets;"
psql -d postgres -c "CREATE DATABASE event_booking_test OWNER tickets;"
```

Copy `.env.example` to `.env` and set `JWT_SECRET` to a random string of at least 32 characters:

```sh
cp .env.example .env
```

### 2. Backend Setup & Run

```sh
uv sync --frozen
uv run alembic upgrade head
uv run python -m app.cli seed-demo
uv run python -m app.cli create-admin --email admin@example.com --name "Event Admin"
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

- Health check: `http://127.0.0.1:8000/api/health`
- Swagger UI: `http://127.0.0.1:8000/docs`

### 3. Frontend Setup & Run

In a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

## Running Tests

```sh
# Backend tests, coverage (>=90% required), lint & format
uv run pytest --cov=app --cov-report=term-missing
uv run ruff check app tests migrations
uv run ruff format --check app tests migrations

# Frontend unit tests, TypeScript check, production build & formatting
cd frontend
npm test
npm run build
npx prettier --check src vite.config.ts
```

See [docs/test-report.md](docs/test-report.md) for the latest verified test results and [docs/requirements-and-design.md](docs/requirements-and-design.md) for SDLC architecture notes.

## API Overview

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register attendee account |
| `POST` | `/api/auth/login` | Public | Obtain bearer JWT |
| `GET` | `/api/auth/me` | Authenticated | Current user profile |
| `POST` | `/api/events` | Admin | Create an event |
| `GET` | `/api/events` | Authenticated | List upcoming events |
| `GET` | `/api/events/search` | Authenticated | Search by name, venue, category, date, price |
| `GET` | `/api/events/{id}` | Authenticated | Retrieve single event |
| `PUT` | `/api/events/{id}` | Admin | Update event details |
| `DELETE` | `/api/events/{id}` | Admin | Delete event without booking history |
| `POST` | `/api/events/{id}/add-seats` | Admin | Increment `seats_available` |
| `POST` | `/api/events/{id}/book` | Authenticated | Book whole-number tickets |
| `GET` | `/api/bookings/me` | Authenticated | List caller's bookings |
| `POST` | `/api/bookings/{id}/cancel` | Booking Owner | Cancel before event starts & restore seats |

## My AI Usage

- **AI Tools Used:** Antigravity (Gemini)
- **How It Was Used:**
  - Structured the SDLC documentation ([docs/requirements-and-design.md](docs/requirements-and-design.md)) from the functional specification.
  - Practiced TDD Red -> Green -> Refactor cycles across backend authentication, event management, transactional booking/concurrency, and frontend UI tests.
  - Built FastAPI routers/services, PostgreSQL Alembic migrations, and the React + Tailwind CSS interface, verifying every stage against real PostgreSQL and Vitest/Vite builds.
- **Reflection:** Using AI in strict Red -> Green -> Refactor increments kept tests aligned with business rules (such as row-level `SELECT ... FOR UPDATE` locking, price snapshotting, and preventing `is_admin` injection) while catching integration issues early through real database execution.
- **Chat History:** See [prompts/](prompts/README.md) for exporting raw session logs prior to submission.
