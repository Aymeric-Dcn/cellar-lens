import gzip
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Room, now
from ..photos import store, to_jpeg
from ..schemas import RoomIn, RoomOut
from ..views import room_out

router = APIRouter(prefix="/room", tags=["room"])

MAX_SCAN_BYTES = 80 * 1024 * 1024

Surface = Literal["floor", "ceiling", "terracotta"]


@router.put("", response_model=RoomOut)
def set_room(body: RoomIn, session: Session = Depends(get_session)):
    room = session.merge(Room(id=1, **body.model_dump()))
    session.commit()
    return room_out(room)


@router.put("/scan", response_model=RoomOut)
def set_scan(file: UploadFile, request: Request, session: Session = Depends(get_session)):
    """A Gaussian splat (.spz) in room coordinates: metres, y up, origin at the back wall."""
    room = session.get(Room, 1)
    if room is None:
        raise HTTPException(409, "Set the size of the room first")
    raw = file.file.read(MAX_SCAN_BYTES + 1)
    if len(raw) > MAX_SCAN_BYTES:
        raise HTTPException(413, "Scan larger than 80 MB")
    try:
        file.file.seek(0)
        magic = gzip.GzipFile(fileobj=file.file, mode="rb").read(4)
    except (OSError, EOFError) as error:
        raise HTTPException(415, "Send an SPZ scan") from error
    if magic != b"NGSP":
        raise HTTPException(415, "Send an SPZ scan")
    folder = request.app.state.photo_dir
    folder.mkdir(parents=True, exist_ok=True)
    old, room.scan_file = room.scan_file, f"{uuid.uuid4().hex}.spz"
    room.scanned_at = now()
    (folder / room.scan_file).write_bytes(raw)
    session.commit()
    if old:
        (folder / old).unlink(missing_ok=True)
    return room_out(room)


@router.get("/scan")
def read_scan(request: Request, session: Session = Depends(get_session)):
    room = session.get(Room, 1)
    if room is None or not room.scan_file:
        raise HTTPException(404, "No scan of this room")
    return FileResponse(
        request.app.state.photo_dir / room.scan_file,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )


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
