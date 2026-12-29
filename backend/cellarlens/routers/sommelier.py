import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..ai.base import AIError, AIProvider, Tasting
from ..completion import describe, look_up
from ..config import Settings
from ..db import get_session
from ..models import Discovery, DishProfile, Wine, now
from ..photos import to_jpeg, usable
from ..schemas import (
    ComparisonOut,
    CompletionOut,
    DiscoveryOut,
    DishOut,
    LabelOut,
    OtherWine,
    RecommendIn,
    RecommendOut,
    SuggestionOut,
    ValueIn,
    WindowIn,
    WineIn,
    WineOut,
)
from ..sommelier.discover import discover
from ..sommelier.pairing import DishMatch, dishes_for, match_dish
from ..sommelier.recommend import Suggestion, recommend
from ..sommelier.tasting import kept, taste
from ..sommelier.text import normalise
from ..sommelier.window import find_for_wine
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
    return _read(ai, photos)


@router.post("/wines/{wine_id}/reread", response_model=LabelOut)
def reread_label(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Read the photos of a wine again, to check what was entered. Nothing is changed."""
    ai: AIProvider | None = request.app.state.ai
    if ai is None:
        raise HTTPException(503, "No AI model is configured")
    return _read(ai, _pictures(get_wine(session, wine_id), request)[:3])


@router.post("/wines/{wine_id}/compare", response_model=ComparisonOut)
def compare_wines(
    wine_id: int, body: OtherWine, request: Request, session: Session = Depends(get_session)
):
    """Look at both labels and say if this is one wine entered twice. Nothing is changed."""
    ai: AIProvider | None = request.app.state.ai
    if ai is None:
        raise HTTPException(503, "No AI model is configured")
    wines = [get_wine(session, wine_id), get_wine(session, body.other_id)]
    photos = [_pictures(wine, request)[-1] for wine in wines]
    try:
        answer = ai.compare(photos, *map(describe, wines))
    except AIError as error:
        log.warning("Comparison failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error
    return ComparisonOut(same=answer.same, reason=answer.reason[:300])


def _pictures(wine: Wine, request: Request) -> list[bytes]:
    folder = request.app.state.photo_dir
    files = [folder / photo.filename for photo in wine.photos]
    if photos := [file.read_bytes() for file in files if file.exists()]:
        return photos
    raise HTTPException(409, "This wine has no photo")


BUBBLES = ("champagne", "cremant", "prosecco", "cava", "franciacorta")


def _read(ai: AIProvider, photos: list[bytes]) -> LabelOut:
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
        town=reading.town[:80],
        vintage=vintage,
        # Rosé champagne is a champagne first: models hesitate, and it would be entered twice.
        colour="sparkling"
        if normalise(reading.appellation).startswith(BUBBLES)
        else reading.colour,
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
        quad=reading.quad if usable(reading.quad) else None,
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


def _searcher(request: Request) -> AIProvider:
    ai: AIProvider | None = request.app.state.ai
    if ai is None or not ai.can_value:
        raise HTTPException(503, "Values need the Anthropic model, which can search the web")
    return ai


@router.get("/wines/{wine_id}/dishes", response_model=list[DishOut])
def read_dishes(wine_id: int, session: Session = Depends(get_session)):
    """What to cook for this wine."""
    wine = get_wine(session, wine_id)
    known = find_for_wine(wine.appellation or wine.name, wine.colour, wine.grapes)
    found = dishes_for(wine.style, known.name if known else None)
    return [DishOut(en=dish.en, fr=dish.fr, classic=classic) for dish, classic in found]


@router.get("/wines/{wine_id}/tasting", response_model=Tasting | None)
def read_tasting(wine_id: int, lang: Literal["fr", "en"], session: Session = Depends(get_session)):
    """What the sommelier wrote before, or null."""
    return kept(session, get_wine(session, wine_id), lang)


@router.post("/wines/{wine_id}/tasting", response_model=Tasting)
def write_tasting(
    wine_id: int,
    lang: Literal["fr", "en"],
    request: Request,
    session: Session = Depends(get_session),
):
    """Describe a wine once and for all: the next readers get the same note."""
    wine = get_wine(session, wine_id)
    if note := kept(session, wine, lang):
        return note
    ai: AIProvider | None = request.app.state.ai
    if ai is None:
        raise HTTPException(503, "No AI model is configured")
    try:
        return taste(session, wine, lang, ai)
    except AIError as error:
        log.warning("Tasting note failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error


@router.get("/wines/{wine_id}/discover", response_model=DiscoveryOut | None)
def read_discovery(wine_id: int, session: Session = Depends(get_session)):
    """What the last search found, or null."""
    get_wine(session, wine_id)
    return session.get(Discovery, wine_id)


@router.post("/wines/{wine_id}/discover", response_model=DiscoveryOut)
def discover_wines(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Search the web for wines to buy next. Costs a few web searches."""
    ai = _searcher(request)
    wine = get_wine(session, wine_id)
    try:
        found = discover(session, wine, ai)
    except AIError as error:
        log.warning("Discovery failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error
    if not found:
        raise HTTPException(404, "No wine found that is not in the cellar already")
    return found


@router.post("/wines/{wine_id}/value", response_model=WineOut)
def value_wine(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Look up today's price, and the details left blank. Costs a few web searches."""
    ai = _searcher(request)
    wine = get_wine(session, wine_id)
    try:
        found = look_up(session, wine, ai)
    except AIError as error:
        log.warning("Valuation failed: %s", error)
        raise HTTPException(502, "The AI model did not answer") from error
    if not found:
        raise HTTPException(404, "No reliable price found for this wine")
    return wine_out(wine)


@router.put("/wines/{wine_id}/value", response_model=WineOut)
def set_value(wine_id: int, body: ValueIn, session: Session = Depends(get_session)):
    wine = get_wine(session, wine_id)
    wine.value_low, wine.value_high = body.low, body.high
    wine.value_at, wine.value_sources = now(), body.sources
    session.commit()
    return wine_out(wine)


@router.get("/completion", response_model=CompletionOut)
def read_completion(request: Request):
    return request.app.state.completion.status()


@router.post("/completion", response_model=CompletionOut, status_code=202)
def start_completion(request: Request):
    """Look up every wine that needs it. Goes on without the phone that asked."""
    _searcher(request)
    request.app.state.completion.start()
    return request.app.state.completion.status()


@router.delete("/completion", response_model=CompletionOut)
def stop_completion(request: Request):
    request.app.state.completion.stop()
    return request.app.state.completion.status()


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
