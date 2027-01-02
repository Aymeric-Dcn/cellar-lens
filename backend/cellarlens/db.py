"""SQLite engine and per-request sessions."""

from collections.abc import Iterator
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from .migrations import migrate
from .models import Once


def make_engine(data_dir: Path) -> Engine:
    data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{data_dir / 'cellar.db'}", connect_args={"check_same_thread": False}
    )

    @event.listens_for(engine, "connect")
    def configure(connection, _record):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

    migrate(engine)
    return engine


def make_sessions(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)


def get_session(request: Request) -> Iterator[Session]:
    """A change sent with an X-Once key is saved together with it, and never made twice."""
    with request.app.state.sessions() as session:
        if key := request.headers.get("X-Once", "")[:64]:
            try:
                session.add(Once(key=key))
                session.flush()
            except IntegrityError as error:
                raise HTTPException(208, "Already done") from error
        yield session
