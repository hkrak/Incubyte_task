"""Pytest fixtures providing isolated PostgreSQL schemas and test clients."""

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

os.environ.setdefault("JWT_SECRET", "local-test-secret-with-at-least-32-characters")
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://tickets:tickets@localhost:5432/event_booking_test"
)

from app.database import Base, get_session
from app.main import create_app


@pytest.fixture(scope="session")
def db_engine():
    """Create a temporary schema in the *_test PostgreSQL database for the test session."""
    url = os.environ.get("TEST_DATABASE_URL", os.environ["DATABASE_URL"])
    if not make_url(url).database.endswith("_test"):
        raise RuntimeError("Tests must target a database whose name ends with _test")
    schema_name = f"test_{uuid4().hex}"
    root_engine = create_engine(url)
    with root_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema_name}"'))
    scoped_engine = create_engine(url, connect_args={"options": f"-csearch_path={schema_name}"})
    Base.metadata.create_all(scoped_engine)
    yield scoped_engine
    scoped_engine.dispose()
    with root_engine.begin() as conn:
        conn.execute(text(f'DROP SCHEMA "{schema_name}" CASCADE'))
    root_engine.dispose()


@pytest.fixture(autouse=True)
def reset_tables(db_engine):
    """Truncate all application tables before each test."""
    table_names = ", ".join(f'"{tbl.name}"' for tbl in Base.metadata.sorted_tables)
    if table_names:
        with db_engine.begin() as conn:
            conn.execute(text(f"TRUNCATE {table_names} CASCADE"))


@pytest.fixture
def db(db_engine):
    """Yield a fresh SQLAlchemy session bound to the test schema."""
    with Session(db_engine) as session:
        yield session


@pytest.fixture
def fastapi_app(db_engine):
    """Build the FastAPI app with `get_session` overridden to use the test schema."""
    application = create_app()

    def override_session():
        with Session(db_engine) as session:
            yield session

    application.dependency_overrides[get_session] = override_session
    return application


@pytest.fixture
def client(fastapi_app):
    """Return a TestClient against the configured FastAPI app."""
    with TestClient(fastapi_app) as test_client:
        yield test_client


@pytest.fixture
def auth_headers(client, db):
    """Factory fixture to register a user (optionally promoted to admin) and return auth headers."""

    def create_account(email: str = "attendee@example.com", admin: bool = False) -> dict[str, str]:
        password = "secure-test-password"
        reg = client.post(
            "/api/auth/register",
            json={"name": "Test Attendee", "email": email, "password": password},
        )
        assert reg.status_code == 201, reg.text
        if admin:
            db.execute(
                text("UPDATE users SET is_admin = true WHERE email = :email"),
                {"email": email},
            )
            db.commit()
        login = client.post("/api/auth/login", json={"email": email, "password": password})
        assert login.status_code == 200, login.text
        return {"Authorization": f"Bearer {login.json()['access_token']}"}

    return create_account


@pytest.fixture
def admin_headers(auth_headers):
    return auth_headers(email="admin@example.com", admin=True)


@pytest.fixture
def attendee_headers(auth_headers):
    return auth_headers()


@pytest.fixture
def sample_event_payload():
    """Return a valid upcoming event payload."""
    return {
        "event_code": "KATA-101",
        "name": "Symphony Night",
        "venue": "City Concert Hall",
        "category": "concert",
        "starts_at": (datetime.now(UTC) + timedelta(days=5)).isoformat(),
        "ticket_price": "999.50",
        "seats_available": 20,
    }


@pytest.fixture
def created_event(client, admin_headers, sample_event_payload):
    """Create and return an upcoming event via the admin endpoint."""
    res = client.post("/api/events", json=sample_event_payload, headers=admin_headers)
    assert res.status_code == 201, res.text
    return res.json()
