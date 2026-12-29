"""Wines to buy next, in the spirit of one we own."""

from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..ai.base import AIProvider, Find
from ..completion import describe
from ..models import Discovery, Wine, now
from .text import normalise

HIGHEST = 1_000_000


def _words(*parts: str) -> set[str]:
    return set(normalise(" ".join(parts)).split())


def owned(find: Find, wines: Iterable[Wine]) -> bool:
    """The model is told what we own, but it forgets: check. Other cuvées of an estate are fine."""
    estate = _words(find.producer)
    asked = _words(find.producer, find.name, find.appellation)
    for wine in wines:
        # An entry may hold the estate in its name, and leave the producer blank.
        ours = _words(wine.producer, wine.name, wine.appellation)
        if not estate or not estate <= ours:
            continue
        cuvee = _words(wine.name) - _words(wine.appellation) - _words(wine.producer)
        theirs = _words(find.name) - _words(find.appellation) - estate
        if cuvee <= asked and (theirs <= ours):
            return True
    return False


def discover(session: Session, wine: Wine, ai: AIProvider) -> Discovery | None:
    """Search and remember. None when nothing holds up, which keeps the last good answer."""
    wines = list(session.scalars(select(Wine)))
    names = sorted({" ".join(p for p in (w.producer, w.name) if p) for w in wines})
    facts = {
        "Grapes": ", ".join(wine.grapes),
        "Region": ", ".join(p for p in (wine.region, wine.country) if p),
        "Usual price": f"{wine.worth:.0f} euros" if wine.worth else "",
    }
    details = " ".join(f"{label}: {text}." for label, text in facts.items() if text)
    question, wine_id = describe(wine), wine.id
    session.commit()  # Do not hold the database during the search.
    finds, seen = [], set()
    for find, source in ai.discover(question, details, names):
        key = normalise(f"{find.producer} {find.name}")
        if not key or key in seen or owned(find, wines):
            continue
        seen.add(key)
        priced = find.low and find.high and 0 < find.low <= find.high <= HIGHEST
        low, high = (find.low, find.high) if priced else (None, None)
        finds.append(
            {**find.model_dump(exclude={"page"}), "low": low, "high": high, "source": source}
        )
    if not finds:
        return None
    found = session.merge(Discovery(wine_id=wine_id, found_at=now(), finds=finds[:4]))
    session.commit()
    return found
