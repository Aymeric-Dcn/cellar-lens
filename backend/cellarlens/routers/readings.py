"""Photograph labels now, have them read later."""

import json
import secrets
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import Field, TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import handoff
from ..db import get_session
from ..models import Bottle, Rack, Reading, Wine, now
from ..photos import store, to_jpeg
from ..schemas import BottleOut, ReplyIn, ReplyOut, Slot, WineIn
from ..views import bottle_out
from .bottles import TAKEN, _check_exists, _commit, _in_slot
from .photos import CACHED
from .wines import _apply

router = APIRouter(prefix="/readings", tags=["readings"])
SLOTS = TypeAdapter(Annotated[list[Slot], Field(max_length=200)])


def _get(session: Session, reading_id: str) -> Reading:
    reading = session.get(Reading, reading_id)
    if reading is None:
        raise HTTPException(404, "Unknown reading")
    return reading


@router.post("", status_code=201, response_model=list[BottleOut])
def add_reading(
    request: Request,
    files: list[UploadFile],
    slots: Annotated[str, Form(max_length=20_000)] = "[]",
    unplaced: Annotated[int, Form(ge=0, le=200)] = 0,
    session: Session = Depends(get_session),
):
    """Photos of one label, and where its bottles are. Nothing else to fill in."""
    if not 1 <= len(files) <= 3:
        raise HTTPException(422, "Send one to three photos")
    try:
        places = SLOTS.validate_python(json.loads(slots))
    except ValueError as error:
        raise HTTPException(422, "Bad slots") from error
    if not places and not unplaced:
        raise HTTPException(422, "Add at least one bottle")
    bottles = []
    for slot in places:
        _check_exists(session, slot)
        here = _in_slot(session, slot)
        if here and (here.wine_id is not None or here in bottles):
            raise TAKEN
        bottles.append(here or Bottle(**slot.model_dump()))
    bottles += [Bottle() for _ in range(unplaced)]
    # Decoded first: a bad photo must not leave the good ones behind.
    pictures = [to_jpeg(file) for file in files]
    folder = request.app.state.photo_dir
    names = [store(folder, picture) for picture in pictures]
    session.add(Reading(id=secrets.token_hex(6), files=names, bottles=bottles, created_at=now()))
    try:
        _commit(session)
    except HTTPException:
        for name in names:
            (folder / name).unlink(missing_ok=True)
        raise
    handoff.tidy(session, folder)
    return [bottle_out(b) for b in bottles]


@router.get("/export")
def export(request: Request, lang: Literal["fr", "en"], session: Session = Depends(get_session)):
    """Everything someone needs to read the labels: photos, places and a guide."""
    folder = request.app.state.photo_dir
    handoff.tidy(session, folder)
    racks = {r.id: {"rack": r.name, "place": r.place} for r in session.scalars(select(Rack))}
    name = f"cellarlens-{now():%Y-%m-%d}.zip"
    return Response(
        handoff.export(session, folder, lang, racks),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{name}"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/import", response_model=ReplyOut)
def import_reply(body: ReplyIn, request: Request, session: Session = Depends(get_session)):
    """The answer to an export. Sending it twice does no harm."""

    def create(wanted: WineIn) -> Wine:
        wine = Wine()
        _apply(wine, wanted)
        return wine

    return handoff.apply(session, request.app.state.photo_dir, body, create)


@router.get("/{reading_id}/{number}")
def read_picture(
    reading_id: str, number: int, request: Request, session: Session = Depends(get_session)
):
    files = _get(session, reading_id).files
    if (
        not 0 <= number < len(files)
        or not (file := request.app.state.photo_dir / files[number]).exists()
    ):
        raise HTTPException(404, "Unknown photo")
    return FileResponse(file, media_type="image/jpeg", headers=CACHED)


@router.delete("/{reading_id}", status_code=204)
def delete_reading(reading_id: str, request: Request, session: Session = Depends(get_session)):
    """Take the photos back. The bottles stay, to be identified another way."""
    reading = _get(session, reading_id)
    reading.bottles = []
    session.flush()
    handoff.drop(session, reading, request.app.state.photo_dir)
    session.commit()
