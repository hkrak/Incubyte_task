# Test Report

Executed on 13 December 2026 against PostgreSQL 17, Python 3.13.11, and Node/Vitest.

| Check | Result |
| --- | --- |
| Backend integration & concurrency suite (`pytest`) | **39 passed** |
| Backend statement coverage (`--cov=app`) | **98.62%** (minimum required: 90%) |
| Python lint & formatting (`ruff check`, `ruff format --check`) | **Passed** |
| Alembic migration upgrade, model drift check, downgrade & re-upgrade | **Passed** |
| Frontend behavioral tests (`vitest run`) | **5 passed** |
| TypeScript & Vite production build (`tsc -b && vite build`) | **Passed** |
| Frontend formatting (`prettier --check`) | **Passed** |

## Key Scenarios Verified

- Registration normalizes email casing, hashes passwords with Argon2id, rejects duplicate emails (`409`), and rejects `is_admin` injection (`422`).
- JWT verification rejects missing, malformed, expired, and deleted-user tokens (`401`).
- Role-based access control enforces admin-only event mutations (`403` for attendees).
- Event search combines literal substring matching (escaping `%`), category, date range, and price range while rejecting inverted intervals (`422`).
- Booking validates strict integer ticket counts, blocks past events and overselling (`409`), snapshots `total_price`, and decrements `seats_available` atomically.
- Concurrent bookings for limited seats succeed once without overselling; concurrent cancellations restore seats once; events with booking history cannot be deleted (`409`).
- React UI tests verify login errors, non-admin registration, search, disabled booking controls for sold-out/started events, booking confirmation, cancellation confirmation, and admin event creation.

