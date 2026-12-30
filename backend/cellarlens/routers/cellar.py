import csv
import hashlib
import io

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_session
from ..models import Bottle, Rack, Room, Wine, now
from ..schemas import CellarOut, RackOut
from ..views import bottle_out, room_out, wine_out

router = APIRouter(tags=["cellar"])


@router.get("/cellar", response_model=CellarOut)
def read_cellar(request: Request, session: Session = Depends(get_session)):
    """The whole cellar. Phones poll this; the ETag makes an unchanged cellar free."""
    wines = session.scalars(
        select(Wine)
        .options(selectinload(Wine.photos), selectinload(Wine.bottles), selectinload(Wine.shopping))
        .order_by(Wine.id)
    )
    bottles = session.scalars(
        select(Bottle).options(selectinload(Bottle.photos)).order_by(Bottle.id)
    )
    cellar = CellarOut(
        year=now().year,
        racks=[RackOut.model_validate(r) for r in session.scalars(select(Rack).order_by(Rack.id))],
        wines=[wine_out(w) for w in wines],
        bottles=[bottle_out(b) for b in bottles],
        room=room_out(session.get(Room, 1)),
    )
    body = cellar.model_dump_json()
    etag = f'"{hashlib.sha256(body.encode()).hexdigest()[:32]}"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(body, media_type="application/json", headers=headers)


def _safe(value) -> str:
    """Spreadsheets run cells that start with these characters as formulas."""
    text = "" if value is None else str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@router.get("/export.csv")
def export_csv(session: Session = Depends(get_session)):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        "producer,name,appellation,vintage,colour,price,drink_from,drink_to,"
        "rack,row,column,added,opened,rating,tasting_note,empty,value".split(",")
    )
    racks = {r.id: r.name for r in session.scalars(select(Rack))}
    rows = session.scalars(select(Bottle).options(selectinload(Bottle.wine)).order_by(Bottle.id))
    for b in rows:
        w = b.wine or Wine(name="?")
        cells = [w.producer, w.name, w.appellation, w.vintage, w.colour, w.price]
        cells += [w.drink_from, w.drink_to, racks.get(b.rack_id)]
        cells += [None if b.row is None else b.row + 1, None if b.col is None else b.col + 1]
        cells += [b.added_at.date(), b.opened_at and b.opened_at.date(), b.rating, b.tasting_note]
        cells += ["yes" if b.empty else "", w.worth]
        writer.writerow([_safe(c) for c in cells])
    return Response(
        # The BOM makes Excel read accents correctly.
        "\ufeff" + out.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="cellar.csv"'},
    )
