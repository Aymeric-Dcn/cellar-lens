"""When should this wine be drunk?

Windows are typical ageing ranges per appellation, counted in years after the
vintage. They are guidelines: a great producer or a cold cellar can outlast
them, and users can always override them.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

from .text import contains, normalise

DATA = Path(__file__).parent / "data"

Colour = Literal["red", "white", "rose", "sparkling", "sweet", "fortified"]
Style = Literal[
    "sparkling",
    "white_crisp",
    "white_aromatic",
    "white_rich",
    "white_oxidative",
    "sweet",
    "rose",
    "red_light",
    "red_medium",
    "red_full",
    "fortified",
]
Status = Literal["too_young", "ready", "peak", "drink_soon", "past"]

DEFAULT_STYLE: dict[str, Style] = {
    "red": "red_medium",
    "white": "white_crisp",
    "rose": "rose",
    "sparkling": "sparkling",
    "sweet": "sweet",
    "fortified": "fortified",
}

# Years after the vintage: drinkable, peak starts, peak ends, last call.
DEFAULT_AGEING: dict[str, tuple[int, int, int, int]] = {
    "sparkling": (0, 1, 3, 5),
    "white_crisp": (1, 1, 3, 4),
    "white_aromatic": (1, 2, 5, 8),
    "white_rich": (2, 3, 7, 10),
    "white_oxidative": (6, 10, 30, 50),
    "sweet": (2, 5, 15, 25),
    "rose": (0, 1, 2, 3),
    "red_light": (1, 2, 4, 5),
    "red_medium": (2, 3, 7, 10),
    "red_full": (3, 6, 12, 18),
    "fortified": (3, 8, 25, 40),
}


@dataclass(frozen=True)
class Appellation:
    name: str
    region: str
    country: str
    colour: Colour
    style: Style
    ageing: tuple[int, int, int, int]
    keys: tuple[str, ...]


@dataclass(frozen=True)
class Window:
    drink_from: int
    peak_from: int
    peak_to: int
    drink_to: int
    source: str


@lru_cache
def appellations() -> list[Appellation]:
    rows = json.loads((DATA / "appellations.json").read_text("utf-8"))
    return [
        Appellation(
            name=row["name"],
            region=row["region"],
            country=row["country"],
            colour=row["colour"],
            style=row["style"],
            ageing=tuple(row["ageing"]),
            keys=tuple(normalise(k) for k in [row["name"], *row.get("aliases", [])]),
        )
        for row in rows
    ]


def find_appellation(text: str, colour: str | None = None) -> Appellation | None:
    """The most specific appellation named in the text ("Chablis Grand Cru" beats "Chablis")."""
    haystack = normalise(text)
    best: tuple[int, Appellation] | None = None
    for candidate in appellations():
        if colour and candidate.colour != colour:
            continue
        length = max((len(k) for k in candidate.keys if contains(haystack, k)), default=0)
        if length and (best is None or length > best[0]):
            best = (length, candidate)
    return best[1] if best else None


def find_for_wine(place: str, colour: str, grapes: Sequence[str] = ()) -> Appellation | None:
    """In Alsace the grape says more than the place: a Gewurztraminer outlives a Sylvaner."""
    known = find_appellation(place, colour)
    if known and len(grapes) == 1:
        precise = find_appellation(f"{known.name} {grapes[0]}", colour)
        if precise and precise.name.startswith(known.name):
            return precise
    return known


def estimate(
    *,
    appellation: str,
    colour: str,
    style: str,
    vintage: int | None,
    this_year: int,
    ai_ageing: tuple[int, int] | None = None,
    grapes: Sequence[str] = (),
) -> Window:
    """Appellation first, then the AI's reading, then the wine's style."""
    if vintage is None:
        # Non-vintage wines are sold ready to drink.
        years = {"fortified": 20, "sweet": 8}.get(colour, 3)
        return Window(this_year, this_year, this_year + years - 1, this_year + years, "style")

    known = find_for_wine(appellation, colour, grapes)
    if known:
        ageing, source = known.ageing, "appellation"
    elif ai_ageing:
        first, last = ai_ageing
        span = last - first
        ageing = (first, first + round(span * 0.25), first + round(span * 0.75), last)
        source = "ai"
    else:
        ageing, source = DEFAULT_AGEING[style], "style"
    return Window(*(vintage + years for years in ageing), source=source)


def status(year: int, drink_from: int, peak_from: int, peak_to: int, drink_to: int) -> Status:
    if year > drink_to:
        return "past"
    if year < drink_from:
        return "too_young"
    if year > peak_to or year == drink_to:
        return "drink_soon"
    return "peak" if year >= peak_from else "ready"
