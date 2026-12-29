from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Wine, now
from ..schemas import WineIn, WineOut
from ..sommelier.window import DEFAULT_STYLE, Style, Window, estimate, find_appellation
from ..views import wine_out

router = APIRouter(prefix="/wines", tags=["wines"])


def get_wine(session: Session, wine_id: int) -> Wine:
    wine = session.get(Wine, wine_id)
    if wine is None:
        raise HTTPException(404, "Unknown wine")
    return wine


def work_out(body: WineIn) -> tuple[Style, Window]:
    """Fill in the style and drinking window the user left blank."""
    # Labels often carry the appellation in the main name ("Château X Pauillac").
    place = body.appellation or body.name
    known = find_appellation(place, body.colour)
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
    )


def _apply(wine: Wine, body: WineIn) -> None:
    style, window = work_out(body)
    named = ("producer", "name", "appellation", "vintage")
    if any(getattr(wine, key) != getattr(body, key) for key in named):
        # The value found belonged to another wine.
        wine.value_low = wine.value_high = wine.value_at = None
        wine.value_sources = []
    for key, value in body.model_dump(exclude={"style", "window", "ai_ageing"}).items():
        setattr(wine, key, value)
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


@router.delete("/{wine_id}", status_code=204)
def delete_wine(wine_id: int, request: Request, session: Session = Depends(get_session)):
    """Remove a wine entered by mistake, with its bottles and photos."""
    wine = get_wine(session, wine_id)
    photos = [*wine.photos, *(p for b in wine.bottles for p in b.photos)]
    files = [request.app.state.photo_dir / photo.filename for photo in photos]
    session.delete(wine)
    session.commit()
    for file in files:
        file.unlink(missing_ok=True)
