"""SQLAlchemy engine, declarative base, and request-scoped session dependency."""

from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session

from app.config import get_settings


class Base(DeclarativeBase):
    """Shared declarative base for ORM models."""


@lru_cache
def get_engine() -> Engine:
    """Create and cache the PostgreSQL engine lazily."""
    return create_engine(get_settings().database_url, pool_pre_ping=True)


def get_session() -> Generator[Session]:
    """Yield one SQLAlchemy Session per HTTP request."""
    with Session(get_engine()) as session:
        yield session
