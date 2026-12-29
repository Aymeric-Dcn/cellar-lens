"""How well does a style of wine go with a dish?"""

import json
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache

from .text import contains, normalise, singular
from .window import DATA

# A style a dish does not mention is a poor match, not an impossible one.
UNLISTED = 0.15
CLASSIC_BONUS = 0.12
# Below this, a dish is not worth suggesting for a bottle.
GOOD_ENOUGH = 0.7


@dataclass(frozen=True)
class Dish:
    id: str
    en: str
    fr: str
    keys: tuple[str, ...]
    weights: Mapping[str, float]
    classics: tuple[str, ...]
    # A cooking method ("barbecue") only counts when no actual food was named.
    fallback: bool = False


@dataclass(frozen=True)
class DishMatch:
    """What we understood from the user's words."""

    labels_en: tuple[str, ...]
    labels_fr: tuple[str, ...]
    weights: Mapping[str, float]
    classics: frozenset[str] = frozenset()
    source: str = "rules"


def _key(text: str) -> str:
    return singular(normalise(text))


@lru_cache
def dishes() -> list[Dish]:
    rows = json.loads((DATA / "dishes.json").read_text("utf-8"))
    return [
        Dish(
            id=row["id"],
            en=row["en"],
            fr=row["fr"],
            keys=tuple({_key(k) for k in [row["en"], row["fr"], *row["keywords"]]}),
            weights=row["weights"],
            classics=tuple(row["classics"]),
            fallback=row.get("fallback", False),
        )
        for row in rows
    ]


def match_dish(text: str) -> DishMatch | None:
    """Recognise dishes by keyword, longest first.

    Each match consumes its words, so "chicken curry" finds both chicken and
    curry while "goat cheese" does not also count as generic "cheese".
    """
    remaining = _key(text)
    found: list[Dish] = []
    candidates = sorted(
        ((key, dish) for dish in dishes() for key in dish.keys),
        key=lambda pair: len(pair[0]),
        reverse=True,
    )
    for key, dish in candidates:
        if contains(remaining, key):
            remaining = f" {remaining} ".replace(f" {key} ", " | ", 1).strip()
            if dish not in found:
                found.append(dish)
    found = [d for d in found if not d.fallback] or found
    if not found:
        return None
    return DishMatch(
        labels_en=tuple(d.en for d in found),
        labels_fr=tuple(d.fr for d in found),
        weights=_blend([d.weights for d in found]),
        classics=frozenset(c for d in found for c in d.classics),
    )


def _blend(profiles: list[Mapping[str, float]]) -> dict[str, float]:
    """A wine for several dishes has to suit all of them, so the worst match counts double."""
    if len(profiles) == 1:
        return dict(profiles[0])
    styles = {s for p in profiles for s in p}
    blended = {}
    for style in styles:
        scores = [p.get(style, UNLISTED) for p in profiles]
        blended[style] = (sum(scores) + min(scores)) / (len(scores) + 1)
    return blended


def pairing_score(match: DishMatch, style: str, appellation: str | None) -> tuple[float, bool]:
    """Score from 0 to 1, and whether this is a textbook pairing."""
    score = match.weights.get(style, UNLISTED)
    classic = appellation in match.classics
    return min(1.0, score + (CLASSIC_BONUS if classic else 0)), classic


def dishes_for(style: str, appellation: str | None, limit: int = 6) -> list[tuple[Dish, bool]]:
    """The other way round: what to cook for this bottle. Textbook pairings come first."""
    ranked = []
    for order, dish in enumerate(dishes()):
        match = DishMatch((dish.en,), (dish.fr,), dish.weights, frozenset(dish.classics))
        score, classic = pairing_score(match, style, appellation)
        if score >= GOOD_ENOUGH:
            ranked.append((not classic, -score, order, dish))
    return [(dish, not other) for other, _, _, dish in sorted(ranked, key=lambda r: r[:3])[:limit]]
