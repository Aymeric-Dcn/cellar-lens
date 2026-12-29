import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import TypeAdapter
from sqlalchemy.orm import Session

from ..ai.base import AIError, AIProvider
from ..db import get_session
from ..models import Bottle, Photo, Wine
from ..photos import cut_out, store, to_jpeg, usable
from ..schemas import CropIn, Quad, WineOut
from ..views import wine_out

router = APIRouter(prefix="/photos", tags=["photos"])
log = logging.getLogger(__name__)
CACHED = {"Cache-Control": "private, max-age=31536000, immutable"}


def _get(session: Session, photo_id: int) -> Photo:
    photo = session.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(404, "Unknown photo")
    return photo


@router.post("", status_code=201)
def upload_photo(
    request: Request,
    file: UploadFile,
    wine_id: Annotated[int | None, Form()] = None,
    bottle_id: Annotated[int | None, Form()] = None,
    quad: Annotated[str | None, Form(max_length=400)] = None,
    session: Session = Depends(get_session),
) -> dict[str, int]:
    """Attach a label photo to a wine, or a photo of the spot to a bottle.

    `quad` is where the label is, as JSON, when it is already known.
    """
    if (wine_id is None) == (bottle_id is None):
        raise HTTPException(422, "Give either wine_id or bottle_id")
    corners = None
    if quad is not None:
        try:
            corners = TypeAdapter(Quad).validate_python(json.loads(quad))
        except ValueError as error:
            raise HTTPException(422, "Bad label corners") from error
    owner = session.get(Wine, wine_id) if wine_id else session.get(Bottle, bottle_id)
    if owner is None:
        raise HTTPException(404, "Nothing to attach this photo to")
    jpeg = to_jpeg(file)
    filename = store(request.app.state.photo_dir, jpeg)
    photo = Photo(wine_id=wine_id, bottle_id=bottle_id, filename=filename)
    if wine_id and usable(corners):
        photo.quad = corners
        photo.label_file = store(request.app.state.photo_dir, cut_out(jpeg, corners))
    session.add(photo)
    session.commit()
    return {"id": photo.id}


@router.get("/{photo_id}")
def read_photo(photo_id: int, request: Request, session: Session = Depends(get_session)):
    file = request.app.state.photo_dir / _get(session, photo_id).filename
    if not file.exists():
        raise HTTPException(404, "Photo file is missing")
    return FileResponse(file, media_type="image/jpeg", headers=CACHED)


@router.get("/{photo_id}/label")
def read_label_picture(photo_id: int, request: Request, session: Session = Depends(get_session)):
    photo = _get(session, photo_id)
    if not photo.label_file:
        raise HTTPException(404, "The label was not cut out of this photo")
    file = request.app.state.photo_dir / photo.label_file
    return FileResponse(file, media_type="image/jpeg", headers=CACHED)


@router.put("/{photo_id}/label", response_model=WineOut)
def cut_label(
    photo_id: int, body: CropIn, request: Request, session: Session = Depends(get_session)
):
    """Cut the label out of its photo, at the given corners or where the AI sees it."""
    photo = _get(session, photo_id)
    if photo.wine is None:
        raise HTTPException(422, "This is not the photo of a label")
    folder = request.app.state.photo_dir
    jpeg = (folder / photo.filename).read_bytes()
    quad = body.quad
    if quad is None:
        ai: AIProvider | None = request.app.state.ai
        if ai is None:
            raise HTTPException(503, "No AI model is configured")
        try:
            quad = ai.find_label(jpeg)
        except AIError as error:
            log.warning("Label search failed: %s", error)
            raise HTTPException(502, "The AI model did not answer") from error
    if not usable(quad):
        raise HTTPException(422, "No label with these corners")
    old = photo.label_file
    photo.quad, photo.label_file = quad, store(folder, cut_out(jpeg, quad))
    session.commit()
    if old:
        (folder / old).unlink(missing_ok=True)
    return wine_out(photo.wine)


@router.delete("/{photo_id}", status_code=204)
def delete_photo(photo_id: int, request: Request, session: Session = Depends(get_session)):
    photo = _get(session, photo_id)
    files = photo.files
    session.delete(photo)
    session.commit()
    for name in files:
        (request.app.state.photo_dir / name).unlink(missing_ok=True)
