from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Shopping, Wine, now
from ..schemas import OtherWine, ShoppingIn, TownsIn, WineIn, WineOut
from ..sommelier.text import normalise
from ..sommelier.window import DEFAULT_STYLE, Style, Window, estimate, find_for_wine
from ..views import wine_out

router = APIRouter(prefix="/wines", tags=["wines"])


def get_wine(session: Session, wine_id: int) -> Wine:
    wine = session.get(Wine, wine_id)
    if wine is None:
        raise HTTPException(404, "Unknown wine")
    return wine


YEARS = ("drink_from", "peak_from", "peak_to", "drink_to")


def work_out(body: WineIn) -> tuple[Style, Window]:
    """Fill in the style and drinking window the user left blank."""
    # Labels often carry the appellation in the main name ("Château X Pauillac").
    place = body.appellation or body.name
    known = find_for_wine(place, body.colour, body.grapes)
    style = body.style or (known.style if known else DEFAULT_STYLE[body.colour])
    if body.window:
        return style, Window(**body.window.model_dump(), source="manual")
    return style, estimate(
        appellation=place,
        colour=body.colour,
        style=style,
        vintage=body.vintage,
        this_year=now().year,
        ai_ageing=body.ai_ageing,
        grapes=body.grapes,
    )


def refresh_windows(session: Session) -> int:
    """Our ageing table gets better over time: wines entered earlier follow it too."""
    changed = 0
    for wine in session.scalars(select(Wine).where(Wine.window_source != "manual")):
        place = wine.appellation or wine.name
        if wine.vintage is None or not find_for_wine(place, wine.colour, wine.grapes):
            continue
        window = estimate(
            appellation=place,
            colour=wine.colour,
            style=wine.style,
            vintage=wine.vintage,
            this_year=now().year,
            grapes=wine.grapes,
        )
        before = [getattr(wine, key) for key in YEARS]
        for key in YEARS:
            setattr(wine, key, getattr(window, key))
        wine.window_source = window.source
        changed += before != [getattr(wine, key) for key in YEARS]
    session.commit()
    return changed


def _apply(wine: Wine, body: WineIn) -> None:
    style, window = work_out(body)
    named = ("producer", "name", "appellation", "vintage")
    if any(getattr(wine, key) != getattr(body, key) for key in named):
        # The value found belonged to another wine.
        wine.value_low = wine.value_high = wine.value_at = None
        wine.value_sources = []
    for key, value in body.model_dump(exclude={"style", "window", "ai_ageing", "town"}).items():
        setattr(wine, key, value)
    if body.town is not None:
        wine.town = body.town.strip()
    wine.style = style
    wine.drink_from, wine.peak_from = window.drink_from, window.peak_from
    wine.peak_to, wine.drink_to = window.peak_to, window.drink_to
    wine.window_source = window.source


@router.post("", status_code=201, response_model=WineOut)
def create_wine(body: WineIn, session: Session = Depends(get_session)):
    wine = Wine()
    _apply(wine, body)
    session.add(wine)
    session.commit()
    return wine_out(wine)


@router.put("/{wine_id}", response_model=WineOut)
def update_wine(wine_id: int, body: WineIn, session: Session = Depends(get_session)):
    wine = get_wine(session, wine_id)
    _apply(wine, body)
    session.commit()
    return wine_out(wine)


def settle(session: Session, wine_id: int, wanted: bool) -> None:
    session.merge(Shopping(wine_id=wine_id, wanted=wanted, said_at=now()))


@router.put("/{wine_id}/shopping", response_model=WineOut)
def set_shopping(wine_id: int, body: ShoppingIn, session: Session = Depends(get_session)):
    """Put a wine on the shopping list, or take it off until the next bottle is drunk."""
    wine = get_wine(session, wine_id)
    settle(session, wine_id, body.wanted)
    session.commit()
    session.refresh(wine)
    return wine_out(wine)


@router.post("/towns", response_model=list[int])
def set_towns(body: TownsIn, session: Session = Depends(get_session)):
    """Place estates by name. A town already there is kept. Returns the wines changed."""
    towns = {normalise(estate): town.strip()[:80] for estate, town in body.towns.items()}
    changed = []
    for wine in session.scalars(select(Wine).where(Wine.town == "")):
        if town := towns.get(normalise(wine.producer or wine.name)):
            wine.town = town
            changed.append(wine.id)
    session.commit()
    return changed


def _pair(session: Session, wine_id: int, body: OtherWine) -> tuple[Wine, Wine]:
    if wine_id == body.other_id:
        raise HTTPException(422, "This is the same entry")
    return get_wine(session, wine_id), get_wine(session, body.other_id)


@router.post("/{wine_id}/merge", response_model=WineOut)
def merge_wines(wine_id: int, body: OtherWine, session: Session = Depends(get_session)):
    """The same wine entered twice: this entry takes over the other's bottles and photos."""
    wine, other = _pair(session, wine_id, body)
    for key in (
        "producer",
        "appellation",
        "region",
        "country",
        "town",
        "vintage",
        "grapes",
        "price",
    ):
        if not getattr(wine, key):
            setattr(wine, key, getattr(other, key))
    if other.notes and other.notes not in wine.notes:
        wine.notes = f"{wine.notes}\n{other.notes}".strip()[:4000]
    if wine.value_low is None:
        wine.value_low, wine.value_high = other.value_low, other.value_high
        wine.value_at, wine.value_sources = other.value_at, other.value_sources
    # Before ours, so that the label shown stays the one of this entry.
    wine.photos = [*other.photos, *wine.photos]
    wine.bottles = [*wine.bottles, *other.bottles]
    session.flush()
    session.refresh(other)
    session.delete(other)
    session.commit()
    session.refresh(wine)
    return wine_out(wine)


@router.post("/{wine_id}/different", response_model=WineOut)
def tell_apart(wine_id: int, body: OtherWine, session: Session = Depends(get_session)):
    """Two entries that look alike but are not the same wine."""
    wine, other = _pair(session, wine_id, body)
    wine.not_same = sorted({*wine.not_same, other.id})
    other.not_same = sorted({*other.not_same, wine.id})
    session.commit()
    return wine_out(wine)


@router.delete("/{wine_id}", status_code=204)
def delete_wine(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Remove a wine entered by mistake, with its bottles and photos."""
    wine = get_wine(session, wine_id)
    photos = [*wine.photos, *(p for b in wine.bottles for p in b.photos)]
    files = [request.app.state.photo_dir / name for photo in photos for name in photo.files]
    session.delete(wine)
    session.commit()
    for file in files:
        file.unlink(missing_ok=True)
