import logging

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..ai.base import AIError, AIProvider
from ..config import Settings
from ..db import get_session
from ..models import DishProfile, Wine, now
from ..photos import to_jpeg
from ..schemas import (
    LabelOut,
    RecommendIn,
    RecommendOut,
    SuggestionOut,
    WindowIn,
    WineIn,
    WineOut,
)
from ..sommelier.pairing import DishMatch, match_dish
from ..sommelier.recommend import Suggestion, recommend
from ..sommelier.text import normalise
from ..views import wine_out
from .wines import get_wine, work_out

router = APIRouter(tags=["sommelier"])
log = logging.getLogger(__name__)


@router.post("/labels/read", response_model=LabelOut)
def read_label(files: list[UploadFile], request: Request):
    """Read a label (front, and back if you like) into a draft wine."""
    ai: AIProvider | None = request.app.state.ai
    if ai is None:
        raise HTTPException(503, "No AI model is configured")
    if not 1 <= len(files) <= 3:
        raise HTTPException(422, "Send one to three photos")
    photos = [to_jpeg(file) for file in files]
    try:
        reading = ai.read_label(photos)
    except AIError as error:
        log.warning("Label reading failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error
    if not reading.is_wine_label:
        raise HTTPException(422, "No wine label found in this photo")

    vintage = reading.vintage
    if vintage is not None and not 1850 <= vintage <= now().year:
        vintage = None
    first = max(0, min(reading.ageing_min_years, 60))
    last = max(first + 1, min(reading.ageing_max_years, 100))
    wine = WineIn(
        producer=reading.producer[:160],
        name=(reading.name or reading.appellation or reading.producer or "?")[:200],
        appellation=reading.appellation[:160],
        region=reading.region[:120],
        country=reading.country[:80],
        vintage=vintage,
        colour=reading.colour,
        grapes=reading.grapes[:20],
        ai_ageing=(first, last),
    )
    style, window = work_out(wine)
    return LabelOut(
        wine=wine,
        window=WindowIn(
            drink_from=window.drink_from,
            peak_from=window.peak_from,
            peak_to=window.peak_to,
            drink_to=window.drink_to,
        ),
        window_source=window.source,
        style=style,
        confidence=reading.confidence,
    )


@router.post("/recommend", response_model=RecommendOut)
def recommend_wines(
    body: RecommendIn, request: Request, session: Session = Depends(get_session)
) -> RecommendOut:
    settings: Settings = request.app.state.settings
    text = body.dish.strip()
    dish = _understand(text, request.app.state.ai, session) if text else None

    wines = session.scalars(select(Wine).options(selectinload(Wine.bottles))).all()
    bottles = {
        w.id: [b.id for b in w.bottles if b.opened_at is None and not b.empty] for w in wines
    }
    result = recommend(
        [w for w in wines if bottles[w.id]],
        year=now().year,
        dish=dish,
        colours=body.colours,
        max_price=body.max_price,
        occasion=body.occasion,
        keep_above=settings.keep_above,
    )

    def out(s: Suggestion) -> SuggestionOut:
        return SuggestionOut(bottle_ids=bottles[s.wine_id], **vars(s))

    return RecommendOut(
        dish_understood=(dish is not None) if text else None,
        dish_labels_en=list(dish.labels_en) if dish else [],
        dish_labels_fr=list(dish.labels_fr) if dish else [],
        dish_source=dish.source if dish else None,
        suggestions=[out(s) for s in result.suggestions],
        held_back=[out(s) for s in result.held_back],
        over_budget=result.over_budget,
        too_young=result.too_young,
    )


@router.post("/wines/{wine_id}/value", response_model=WineOut)
def value_wine(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Look up what this wine sells for today. Costs a few web searches."""
    ai: AIProvider | None = request.app.state.ai
    if ai is None or not ai.can_value:
        raise HTTPException(503, "Values need the Anthropic model, which can search the web")
    wine = get_wine(session, wine_id)
    words = [wine.producer, wine.name, wine.appellation, str(wine.vintage or "non-vintage")]
    # The name is often the appellation again.
    label = ", ".join(dict.fromkeys(w for w in words if w))
    try:
        found = ai.value(f"{label} ({wine.colour})")
    except AIError as error:
        log.warning("Valuation failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error
    if found is None or not 0 < found.low <= found.high <= 1_000_000:
        raise HTTPException(404, "No reliable price found for this wine")
    wine.value_low, wine.value_high = found.low, found.high
    wine.value_at, wine.value_sources = now(), found.sources
    session.commit()
    return wine_out(wine)


def _understand(text: str, ai: AIProvider | None, session: Session) -> DishMatch | None:
    """Our own list first, then what the AI said last time, then the AI."""
    if known := match_dish(text):
        return known
    key = normalise(text)
    if not key:
        return None
    if cached := session.get(DishProfile, key):
        return DishMatch((text,), (text,), cached.weights, source="ai")
    if ai is None:
        return None
    try:
        answer = ai.describe_dish(text)
    except AIError as error:
        log.warning("Dish lookup failed: %s", error)
        return None
    if not answer.is_food:
        return None
    weights = {
        style: max(0.0, min(1.0, value))
        for style, value in answer.model_dump(exclude={"is_food"}).items()
    }
    session.merge(DishProfile(dish=key, weights=weights))
    session.commit()
    return DishMatch((text,), (text,), weights, source="ai")
