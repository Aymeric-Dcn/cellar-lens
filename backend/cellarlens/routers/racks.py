from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Bottle, Rack
from ..schemas import RackIn, RackOut

router = APIRouter(prefix="/racks", tags=["racks"])


def _get(session: Session, rack_id: int) -> Rack:
    rack = session.get(Rack, rack_id)
    if rack is None:
        raise HTTPException(404, "Unknown rack")
    return rack


@router.post("", status_code=201, response_model=RackOut)
def create_rack(body: RackIn, session: Session = Depends(get_session)):
    rack = Rack(**body.model_dump())
    session.add(rack)
    session.commit()
    return rack


@router.put("/{rack_id}", response_model=RackOut)
def update_rack(rack_id: int, body: RackIn, session: Session = Depends(get_session)):
    rack = _get(session, rack_id)
    inside = session.scalars(
        select(Bottle).where(Bottle.rack_id == rack_id, Bottle.opened_at.is_(None))
    )
    missing = set(body.missing)
    stranded = [
        b for b in inside if b.row >= body.rows or b.col >= body.cols or (b.row, b.col) in missing
    ]
    if stranded:
        raise HTTPException(409, f"{len(stranded)} bottle(s) would no longer have a slot")
    for key, value in body.model_dump().items():
        setattr(rack, key, value)
    session.commit()
    return rack


@router.delete("/{rack_id}", status_code=204)
def delete_rack(rack_id: int, session: Session = Depends(get_session)):
    """Bottles survive their rack: they go back to the unplaced pile."""
    rack = _get(session, rack_id)
    for bottle in session.scalars(select(Bottle).where(Bottle.rack_id == rack_id)):
        bottle.rack_id = bottle.row = bottle.col = None
    session.flush()
    session.delete(rack)
    session.commit()
