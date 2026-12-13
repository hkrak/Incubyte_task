"""Operator CLI commands for seeding demo events and creating admin accounts."""

import argparse
import getpass
import os
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_engine
from app.models import Event, User
from app.schemas import RegisterInput
from app.security import password_hasher


def create_admin(email: str, name: str) -> None:
    """Create an administrator account without modifying any existing user."""
    password = os.environ.get("BOOKING_ADMIN_PASSWORD") or getpass.getpass("Admin password: ")
    validated = RegisterInput(email=email, name=name, password=password)
    with Session(get_engine()) as db:
        if db.scalar(select(User.id).where(User.email == validated.email)):
            raise SystemExit("An account already uses this email.")
        db.add(
            User(
                email=validated.email,
                name=validated.name,
                password_hash=password_hasher.hash(validated.password),
                is_admin=True,
            )
        )
        db.commit()
    print("Administrator created.")


def seed_demo() -> None:
    """Insert sample upcoming events idempotently."""
    sample_events = [
        (
            "DEMO-JAZZ",
            "The Riverside Quartet",
            "Riverfront Hall, Bengaluru",
            "concert",
            7,
            "1250.00",
            48,
        ),
        (
            "DEMO-BUILD",
            "Builders' Assembly",
            "Convention House, Hyderabad",
            "conference",
            10,
            "2400.00",
            120,
        ),
        ("DEMO-STAGE", "The Last Platform", "Studio Theatre, Mumbai", "theatre", 12, "850.00", 24),
        ("DEMO-PLAY", "Sunday Badminton Open", "Eastside Courts, Pune", "sports", 15, "450.00", 64),
        (
            "DEMO-ACOUSTIC",
            "An Acoustic Evening",
            "Garden Amphitheatre, Delhi",
            "concert",
            18,
            "950.00",
            0,
        ),
        (
            "DEMO-DESIGN",
            "Design in Practice",
            "Assembly Rooms, Bengaluru",
            "conference",
            21,
            "1800.00",
            80,
        ),
    ]
    inserted = 0
    with Session(get_engine()) as db:
        for code, name, venue, category, days, price, seats in sample_events:
            if db.scalar(select(Event.id).where(Event.event_code == code)):
                continue
            db.add(
                Event(
                    event_code=code,
                    name=name,
                    venue=venue,
                    category=category,
                    starts_at=(datetime.now(UTC) + timedelta(days=days)).replace(
                        hour=13, minute=0, second=0, microsecond=0
                    ),
                    ticket_price=price,
                    seats_available=seats,
                )
            )
            inserted += 1
        db.commit()
    print(f"Created {inserted} demonstration events.")


def main() -> None:
    """CLI entrypoint."""
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    admin_cmd = sub.add_parser("create-admin")
    admin_cmd.add_argument("--email", required=True)
    admin_cmd.add_argument("--name", required=True)
    sub.add_parser("seed-demo")
    args = parser.parse_args()
    if args.command == "create-admin":
        create_admin(args.email, args.name)
    else:
        seed_demo()


if __name__ == "__main__":
    main()
