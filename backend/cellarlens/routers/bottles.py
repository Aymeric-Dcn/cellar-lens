from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Bottle, Rack, now
from ..schemas import BottleOut, BottlesIn, MoveIn, OpenIn, Slot
from ..views import bottle_out
from .wines import get_wine

router = APIRouter(prefix="/bottles", tags=["bottles"])

TAKEN = HTTPException(409, "There is already a bottle in this slot")


def _get(session: Session, bottle_id: int) -> Bottle:
    bottle = session.get(Bottle, bottle_id)
    if bottle is None:
        raise HTTPException(404, "Unknown bottle")
    return bottle


def _check_exists(session: Session, slot: Slot) -> None:
    rack = session.get(Rack, slot.rack_id)
    if rack is None or slot.row >= rack.rows or slot.col >= rack.cols:
        raise HTTPException(422, "This slot does not exist")


def _commit(session: Session) -> None:
    """The database index is the referee when two phones pick the same slot."""
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise TAKEN from error


@router.post("", status_code=201, response_model=list[BottleOut])
def add_bottles(body: BottlesIn, session: Session = Depends(get_session)):
    get_wine(session, body.wine_id)
    if not body.slots and not body.unplaced:
        raise HTTPException(422, "Add at least one bottle")
    for slot in body.slots:
        _check_exists(session, slot)
    bottles = [Bottle(wine_id=body.wine_id, **slot.model_dump()) for slot in body.slots]
    bottles += [Bottle(wine_id=body.wine_id) for _ in range(body.unplaced)]
    session.add_all(bottles)
    _commit(session)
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
        other = session.scalar(
            select(Bottle).where(
                Bottle.rack_id == target.rack_id,
                Bottle.row == target.row,
                Bottle.col == target.col,
                Bottle.opened_at.is_(None),
                Bottle.id != bottle.id,
            )
        )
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
    bottle.opened_at = bottle.opened_at or now()
    bottle.rating, bottle.tasting_note = body.rating, body.tasting_note
    session.commit()
    return bottle_out(bottle)


@router.post("/{bottle_id}/restore", response_model=BottleOut)
def restore_bottle(bottle_id: int, session: Session = Depends(get_session)):
    """Undo an opening made by mistake."""
    bottle = _get(session, bottle_id)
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
