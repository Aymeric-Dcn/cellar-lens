"""The sommelier's word on a wine: look, nose and palate, when young, mature and old."""

from sqlalchemy.orm import Session

from ..ai.base import AIProvider, Tasting
from ..completion import describe
from ..models import TastingNote, Wine

LANGUAGES = {"fr": "French", "en": "English"}


def _details(wine: Wine) -> str:
    facts = {
        "Grapes": ", ".join(wine.grapes),
        "Region": ", ".join(p for p in (wine.region, wine.country) if p),
        "Style": wine.style.replace("_", " "),
    }
    return " ".join(f"{label}: {text}." for label, text in facts.items() if text)


def _subject(wine: Wine) -> str:
    return f"{describe(wine)} {_details(wine)} {wine.peak_from}-{wine.peak_to}"


def kept(session: Session, wine: Wine, lang: str) -> dict | None:
    """The note written before, unless the wine was corrected since."""
    found = session.get(TastingNote, (wine.id, lang))
    return found.note if found and found.subject == _subject(wine) else None


def taste(session: Session, wine: Wine, lang: str, ai: AIProvider) -> dict:
    wine_id, subject = wine.id, _subject(wine)
    asked = describe(wine), _details(wine), (wine.peak_from, wine.peak_to), LANGUAGES[lang]
    session.commit()  # Do not hold the database while the model writes.
    note = _tidy(ai.taste(*asked))
    session.merge(TastingNote(wine_id=wine_id, lang=lang, subject=subject, note=note))
    session.commit()
    return note


def remember(session: Session, wine: Wine, lang: str, tasting: Tasting) -> None:
    """Keep a note written elsewhere."""
    note = _tidy(tasting)
    session.merge(TastingNote(wine_id=wine.id, lang=lang, subject=_subject(wine), note=note))


def _tidy(tasting: Tasting) -> dict:
    note = tasting.model_dump()
    low, high = sorted((note["serve_low"], note["serve_high"]))
    return note | {"serve_low": max(4, min(low, 20)), "serve_high": max(4, min(high, 20))}
