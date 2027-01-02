from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Bottle, Rack, now
from ..schemas import BottleOut, BottlesIn, EmptyIn, MoveIn, OpenIn, Slot, UnidentifiedIn
from ..views import bottle_out
from .wines import get_wine, settle

router = APIRouter(prefix="/bottles", tags=["bottles"])

TAKEN = HTTPException(409, "There is already a bottle in this slot")


def _get(session: Session, bottle_id: int) -> Bottle:
    bottle = session.get(Bottle, bottle_id)
    if bottle is None:
        raise HTTPException(404, "Unknown bottle")
    return bottle


def _check_exists(session: Session, slot: Slot) -> None:
    rack = session.get(Rack, slot.rack_id)
    if (
        rack is None
        or slot.row >= rack.rows
        or slot.col >= rack.cols
        or [slot.row, slot.col] in rack.missing
    ):
        raise HTTPException(422, "This slot does not exist")


def _in_slot(session: Session, slot: Slot) -> Bottle | None:
    return session.scalar(
        select(Bottle).where(
            Bottle.rack_id == slot.rack_id,
            Bottle.row == slot.row,
            Bottle.col == slot.col,
            Bottle.opened_at.is_(None),
        )
    )


def _when(said: datetime | None) -> datetime:
    """A phone with a wrong clock does not open bottles in the future."""
    return min(said.astimezone(UTC).replace(tzinfo=None), now()) if said else now()


def _commit(session: Session) -> None:
    """The database index is the referee when two phones pick the same slot."""
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise TAKEN from error


@router.post("", status_code=201, response_model=list[BottleOut])
def add_bottles(body: BottlesIn, session: Session = Depends(get_session)):
    """Add bottles. An unidentified bottle already in a slot becomes this wine."""
    wine = get_wine(session, body.wine_id)
    if not body.slots and not body.unplaced:
        raise HTTPException(422, "Add at least one bottle")
    for slot in body.slots:
        _check_exists(session, slot)
    bottles = []
    for slot in body.slots:
        here = _in_slot(session, slot)
        if here and here.wine_id is None and here not in bottles:
            here.wine_id, here.reading_id = body.wine_id, None
            bottles.append(here)
        else:
            bottles.append(Bottle(wine_id=body.wine_id, **slot.model_dump()))
    bottles += [Bottle(wine_id=body.wine_id) for _ in range(body.unplaced)]
    if wine.shopping or any(b.opened_at for b in wine.bottles):
        # New bottles of a wine we had: it has been bought again.
        if any(b.id is None for b in bottles):
            settle(session, body.wine_id, wanted=False)
    session.add_all(bottles)
    _commit(session)
    return [bottle_out(b) for b in bottles]


@router.post("/unidentified", status_code=201, response_model=list[BottleOut])
def add_unidentified(body: UnidentifiedIn, session: Session = Depends(get_session)):
    """Record which slots are taken now, and read the labels later."""
    for slot in body.slots:
        _check_exists(session, slot)
    look = body.look.model_dump(exclude_none=True)
    bottles = [
        Bottle(look=look, flipped=body.flipped, empty=body.empty, **s.model_dump())
        for s in body.slots
    ]
    session.add_all(bottles)
    _commit(session)
    return [bottle_out(b) for b in bottles]


@router.post("/empty", response_model=list[BottleOut])
def mark_empty(body: EmptyIn, session: Session = Depends(get_session)):
    """Empty bottles kept for their looks, or full ones marked by mistake."""
    bottles = [_get(session, bottle_id) for bottle_id in body.bottle_ids]
    for bottle in bottles:
        bottle.empty = body.empty
    session.commit()
    return [bottle_out(b) for b in bottles]


@router.post("/{bottle_id}/move", response_model=list[BottleOut])
def move_bottle(bottle_id: int, body: MoveIn, session: Session = Depends(get_session)):
    """Move a bottle. If the slot is taken, the two bottles swap places."""
    bottle = _get(session, bottle_id)
    if bottle.opened_at:
        raise HTTPException(409, "This bottle has been opened")
    moved = [bottle]
    if body.slot is None:
        bottle.rack_id = bottle.row = bottle.col = None
    else:
        _check_exists(session, body.slot)
        target = body.slot
        other = _in_slot(session, target)
        if other is bottle:
            other = None
        old = (bottle.rack_id, bottle.row, bottle.col)
        if other:
            # Clear it first: the index never allows two bottles in one slot.
            other.rack_id = other.row = other.col = None
            session.flush()
        bottle.rack_id, bottle.row, bottle.col = target.rack_id, target.row, target.col
        session.flush()
        if other:
            other.rack_id, other.row, other.col = old
            moved.append(other)
    _commit(session)
    return [bottle_out(b) for b in moved]


@router.post("/{bottle_id}/open", response_model=BottleOut)
def open_bottle(bottle_id: int, body: OpenIn, session: Session = Depends(get_session)):
    """Take a bottle out for good. Calling it again edits the tasting note."""
    bottle = _get(session, bottle_id)
    first_time = bottle.opened_at is None
    bottle.opened_at = bottle.opened_at or _when(body.at)
    bottle.rating, bottle.tasting_note = body.rating, body.tasting_note
    if body.keep and first_time and not bottle.empty:
        # The opened one is history. Its slot must be free before the souvenir takes it.
        session.flush()
        kept = ("rack_id", "row", "col", "flipped", "look", "reading_id")
        place = {key: getattr(bottle, key) for key in kept}
        session.add(Bottle(wine_id=bottle.wine_id, empty=True, **place))
    session.commit()
    return bottle_out(bottle)


@router.post("/{bottle_id}/restore", response_model=BottleOut)
def restore_bottle(bottle_id: int, session: Session = Depends(get_session)):
    """Undo an opening made by mistake."""
    bottle = _get(session, bottle_id)
    if bottle.opened_at and not bottle.empty and bottle.rack_id is not None:
        slot = Slot(rack_id=bottle.rack_id, row=bottle.row, col=bottle.col)
        souvenir = _in_slot(session, slot)
        if souvenir and souvenir.empty and souvenir.wine_id == bottle.wine_id:
            # It was this very bottle, kept empty.
            session.delete(souvenir)
            session.flush()
    bottle.opened_at, bottle.rating, bottle.tasting_note = None, None, ""
    _commit(session)
    return bottle_out(bottle)


@router.delete("/{bottle_id}", status_code=204)
def delete_bottle(bottle_id: int, request: Request, session: Session = Depends(get_session)):
    bottle = _get(session, bottle_id)
    files = [request.app.state.photo_dir / photo.filename for photo in bottle.photos]
    session.delete(bottle)
    session.commit()
    for file in files:
        file.unlink(missing_ok=True)
