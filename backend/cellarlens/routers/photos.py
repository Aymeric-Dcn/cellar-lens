from typing import Annotated

from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Bottle, Photo, Wine
from ..photos import store, to_jpeg

router = APIRouter(prefix="/photos", tags=["photos"])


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
    session: Session = Depends(get_session),
) -> dict[str, int]:
    """Attach a label photo to a wine, or a photo of the spot to a bottle."""
    if (wine_id is None) == (bottle_id is None):
        raise HTTPException(422, "Give either wine_id or bottle_id")
    owner = session.get(Wine, wine_id) if wine_id else session.get(Bottle, bottle_id)
    if owner is None:
        raise HTTPException(404, "Nothing to attach this photo to")
    filename = store(request.app.state.photo_dir, to_jpeg(file))
    photo = Photo(wine_id=wine_id, bottle_id=bottle_id, filename=filename)
    session.add(photo)
    session.commit()
    return {"id": photo.id}


@router.get("/{photo_id}")
def read_photo(photo_id: int, request: Request, session: Session = Depends(get_session)):
    file = request.app.state.photo_dir / _get(session, photo_id).filename
    if not file.exists():
        raise HTTPException(404, "Photo file is missing")
    headers = {"Cache-Control": "private, max-age=31536000, immutable"}
    return FileResponse(file, media_type="image/jpeg", headers=headers)


@router.delete("/{photo_id}", status_code=204)
def delete_photo(photo_id: int, request: Request, session: Session = Depends(get_session)):
    photo = _get(session, photo_id)
    session.delete(photo)
    session.commit()
    (request.app.state.photo_dir / photo.filename).unlink(missing_ok=True)
