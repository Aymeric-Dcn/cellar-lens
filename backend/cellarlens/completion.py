"""Looks wines up one after the other, on the server.

It takes ten seconds or more per wine: far longer than a phone stays awake, or
connected. So the phone only starts the work, and may leave.
"""

import json
import logging
import threading
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .ai.base import AIError, AIProvider
from .models import Photo, Wine, now
from .photos import Quad, cut_out, store, usable

log = logging.getLogger(__name__)
# A wrong key or a dead network will not get better with the next wine.
MAX_FAILURES = 3


def describe(wine: Wine) -> str:
    words = [wine.producer, wine.name, wine.appellation, str(wine.vintage or "non-vintage")]
    # The name is often the appellation again.
    label = ", ".join(dict.fromkeys(w for w in words if w))
    return f"{label} ({wine.colour})"


def look_up(session: Session, wine: Wine, ai: AIProvider) -> bool:
    """Today's price and the details left blank. False when no reliable price was found."""
    question = describe(wine)
    session.commit()  # Do not hold the database during the search.
    found = ai.value(question)
    if not found:
        return False
    # Only the blanks: what someone typed or read on the label is better.
    wine.grapes = wine.grapes or found.grapes[:20]
    wine.region = wine.region or found.region[:120]
    wine.country = wine.country or found.country[:80]
    wine.town = wine.town or found.town[:80]
    good = bool(found.low and found.high and found.low <= found.high <= 1_000_000)
    if good:
        wine.value_low, wine.value_high = found.low, found.high
        wine.value_at, wine.value_sources = now(), found.sources
    session.commit()
    return good


def cut_label(session: Session, photo: Photo, folder: Path, quad: Quad | None) -> bool:
    """Keep the label found at these corners as its own picture."""
    if not usable(quad):
        return False
    old = photo.label_file
    jpeg = (folder / photo.filename).read_bytes()
    photo.quad, photo.label_file = quad, store(folder, cut_out(jpeg, quad))
    session.commit()
    if old:
        (folder / old).unlink(missing_ok=True)
    return True


def to_complete(session: Session) -> list[int]:
    """Wines still in the cellar without a value, or whose label was never cut out."""
    return [
        wine.id
        for wine in session.scalars(select(Wine).order_by(Wine.id))
        if _needs_value(wine) or _uncut(wine)
    ]


def _needs_value(wine: Wine) -> bool:
    return wine.value_low is None and any(not b.opened_at and not b.empty for b in wine.bottles)


def _uncut(wine: Wine) -> bool:
    return bool(wine.photos) and not any(photo.label_file for photo in wine.photos)


class Completion:
    def __init__(self, sessions: sessionmaker[Session], ai: AIProvider | None, folder: Path):
        self.sessions, self.ai, self.folder = sessions, ai, folder
        # What is left to do, so that a restart carries on instead of paying twice.
        self.agenda = folder.parent / "completion.json"
        self.lock = threading.Lock()
        self.stopping = threading.Event()
        self.thread: threading.Thread | None = None
        self.done = self.total = 0
        self.not_found: list[int] = []
        self.failed = False

    def status(self) -> dict:
        running = self.thread is not None and self.thread.is_alive()
        return {
            "running": running,
            "done": self.done,
            "total": self.total,
            "not_found": list(self.not_found),
            "failed": self.failed,
        }

    def resume(self) -> None:
        """Carry on with what a restart interrupted."""
        try:
            todo = json.loads(self.agenda.read_text())
        except (OSError, ValueError):
            return
        if todo and self.ai and self.ai.can_value:
            self.start(todo)

    def start(self, todo: list[int] | None = None) -> None:
        with self.lock:
            if self.thread and self.thread.is_alive():
                return
            if todo is None:
                with self.sessions() as session:
                    todo = to_complete(session)
            self.stopping.clear()
            self.done, self.total, self.not_found, self.failed = 0, len(todo), [], False
            self.thread = threading.Thread(target=self._run, args=(todo,), daemon=True)
            self.thread.start()

    def stop(self) -> None:
        self.stopping.set()

    def _run(self, todo: list[int]) -> None:
        failures = 0
        for i, wine_id in enumerate(todo):
            if self.stopping.is_set():
                break
            self.agenda.write_text(json.dumps(todo[i:]))
            try:
                self._complete(wine_id)
                failures = 0
            except Exception as error:  # One wine must not stop the others.
                log.warning("Completion of wine %s failed: %s", wine_id, error)
                failures += 1
                if failures == MAX_FAILURES:
                    self.failed = True
                    break
            self.done += 1
        self.agenda.unlink(missing_ok=True)

    def _complete(self, wine_id: int) -> None:
        with self.sessions() as session:
            wine = session.get(Wine, wine_id)
            if wine is None:
                return
            if _uncut(wine):
                photo = wine.photos[-1]
                try:
                    quad = self.ai.find_label((self.folder / photo.filename).read_bytes())
                    cut_label(session, photo, self.folder, quad)
                except (AIError, OSError) as error:
                    log.warning("No label cut for wine %s: %s", wine_id, error)
            if _needs_value(wine) and not look_up(session, wine, self.ai):
                self.not_found.append(wine_id)
