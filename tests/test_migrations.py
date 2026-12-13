"""Verify Alembic migrations upgrade cleanly, match ORM models, and downgrade safely."""

import os
from uuid import uuid4

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, text

from app.database import Base


def test_alembic_upgrade_matches_models_and_downgrades():
    url = os.environ.get("TEST_DATABASE_URL", os.environ["DATABASE_URL"])
    schema = f"mig_{uuid4().hex}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))

    scoped = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})
    try:
        cfg = Config("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", url)
        with scoped.connect() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")
            ctx = MigrationContext.configure(conn)
            diffs = compare_metadata(ctx, Base.metadata)
            assert diffs == []
            command.downgrade(cfg, "base")
            command.upgrade(cfg, "head")
    finally:
        scoped.dispose()
        with engine.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
