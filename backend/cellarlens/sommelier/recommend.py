"""Rank the wines in the cellar for tonight.

Three questions, in order of weight: does it suit the dish, does it need
drinking, and is it a sensible price for the occasion? The scoring is plain
arithmetic on purpose: every suggestion can be explained, and it works offline.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal, Protocol

from .pairing import DishMatch, pairing_score
from .window import Status, find_appellation, status

Occasion = Literal["everyday", "special"]

MIN_PAIRING = 0.4
WEIGHTS_WITH_DISH = (0.55, 0.30, 0.15)
WEIGHTS_WITHOUT_DISH = (0.0, 0.70, 0.30)


class WineLike(Protocol):
    id: int
    appellation: str
    colour: str
    style: str
    price: float | None
    drink_from: int
    peak_from: int
    peak_to: int
    drink_to: int


@dataclass(frozen=True)
class Suggestion:
    wine_id: int
    score: float
    pairing: float | None
    status: Status
    reasons: list[str]


@dataclass
class Result:
    suggestions: list[Suggestion] = field(default_factory=list)
    # Good matches that are too precious for an ordinary evening.
    held_back: list[Suggestion] = field(default_factory=list)
    over_budget: int = 0
    too_young: int = 0


def urgency(year: int, wine: WineLike) -> float:
    """0 = leave it alone, 1 = open it now."""
    match status(year, wine.drink_from, wine.peak_from, wine.peak_to, wine.drink_to):
        case "too_young":
            return 0.0
        case "ready":
            return 0.35
        case "peak":
            span = max(1, wine.peak_to - wine.peak_from)
            return 0.55 + 0.25 * (year - wine.peak_from) / span
        case "drink_soon":
            return 1.0
        case "past":
            # Probably faded. Worth trying, but no longer the safe choice.
            return max(0.2, 0.75 - 0.15 * (year - wine.drink_to))


def price_fit(price: float | None, occasion: Occasion, keep_above: float) -> float:
    if price is None:
        return 0.5
    if occasion == "everyday":
        return max(0.0, 1 - 0.7 * price / keep_above)
    return min(1.0, price / (1.5 * keep_above))


def recommend(
    wines: Iterable[WineLike],
    *,
    year: int,
    dish: DishMatch | None = None,
    colours: Iterable[str] = (),
    max_price: float | None = None,
    occasion: Occasion = "everyday",
    keep_above: float = 40.0,
) -> Result:
    result = Result()
    wanted = set(colours)
    w_pair, w_urgency, w_price = WEIGHTS_WITH_DISH if dish else WEIGHTS_WITHOUT_DISH

    for wine in wines:
        if wanted and wine.colour not in wanted:
            continue
        pairing, classic = None, False
        if dish:
            known = find_appellation(wine.appellation, wine.colour)
            pairing, classic = pairing_score(dish, wine.style, known.name if known else None)
            if pairing < MIN_PAIRING:
                continue
        if max_price is not None and wine.price is not None and wine.price > max_price:
            result.over_budget += 1
            continue
        state = status(year, wine.drink_from, wine.peak_from, wine.peak_to, wine.drink_to)
        if state == "too_young":
            result.too_young += 1
            continue

        reasons: list[str] = []
        if classic:
            reasons.append("classic_pairing")
        elif pairing is not None:
            reasons.append("great_pairing" if pairing >= 0.85 else "good_pairing")
        reasons.append(state)
        if wine.price is None:
            reasons.append("no_price")

        score = (
            w_pair * (pairing or 0)
            + w_urgency * urgency(year, wine)
            + w_price * price_fit(wine.price, occasion, keep_above)
        )
        precious = wine.price is not None and wine.price > keep_above
        suggestion = Suggestion(wine.id, round(score, 3), pairing, state, reasons)
        if occasion == "everyday" and precious:
            result.held_back.append(suggestion)
        else:
            result.suggestions.append(suggestion)

    result.suggestions.sort(key=lambda s: (-s.score, s.wine_id))
    result.held_back.sort(key=lambda s: (-s.score, s.wine_id))
    return result
