from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Room
from ..photos import store, to_jpeg
from ..schemas import RoomIn, RoomOut
from ..views import room_out

router = APIRouter(prefix="/room", tags=["room"])

Surface = Literal["floor", "ceiling", "terracotta"]


@router.put("", response_model=RoomOut)
def set_room(body: RoomIn, session: Session = Depends(get_session)):
    room = session.merge(Room(id=1, **body.model_dump()))
    session.commit()
    return room_out(room)


@router.put("/{surface}", response_model=RoomOut)
def set_surface(
    surface: Surface, file: UploadFile, request: Request, session: Session = Depends(get_session)
):
    """Dress the 3D room with a picture of the real one."""
    room = session.get(Room, 1)
    if room is None:
        raise HTTPException(409, "Set the size of the room first")
    old = room.surfaces.get(surface)
    # A new dict: SQLAlchemy does not notice changes inside a JSON value.
    room.surfaces = {**room.surfaces, surface: store(request.app.state.photo_dir, to_jpeg(file))}
    session.commit()
    if old:
        (request.app.state.photo_dir / old).unlink(missing_ok=True)
    return room_out(room)


@router.get("/{surface}")
def read_surface(surface: Surface, request: Request, session: Session = Depends(get_session)):
    room = session.get(Room, 1)
    if room is None or surface not in room.surfaces:
        raise HTTPException(404, "No picture for this surface")
    headers = {"Cache-Control": "private, max-age=31536000, immutable"}
    file = request.app.state.photo_dir / room.surfaces[surface]
    return FileResponse(file, media_type="image/jpeg", headers=headers)
