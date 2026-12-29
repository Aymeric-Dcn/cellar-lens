"""Turn database rows into response bodies."""

from .models import Bottle, Room, Wine, now
from .schemas import BottleOut, RoomOut, WineOut
from .sommelier.window import status

WINE_FIELDS = set(WineOut.model_fields) - {"status", "photo_ids"}
BOTTLE_FIELDS = set(BottleOut.model_fields) - {"photo_ids"}


def wine_out(wine: Wine) -> WineOut:
    return WineOut(
        **{name: getattr(wine, name) for name in WINE_FIELDS},
        status=status(now().year, wine.drink_from, wine.peak_from, wine.peak_to, wine.drink_to),
        photo_ids=[photo.id for photo in wine.photos],
    )


def bottle_out(bottle: Bottle) -> BottleOut:
    return BottleOut(
        **{name: getattr(bottle, name) for name in BOTTLE_FIELDS},
        photo_ids=[photo.id for photo in bottle.photos],
    )


def room_out(room: Room | None) -> RoomOut | None:
    if room is None:
        return None
    return RoomOut(
        width=room.width,
        depth=room.depth,
        height=room.height,
        surfaces={name: file.removesuffix(".jpg") for name, file in room.surfaces.items()},
        decor=room.decor,
        scan=room.scan_file and room.scan_file.removesuffix(".spz"),
        scanned_at=room.scanned_at,
    )
