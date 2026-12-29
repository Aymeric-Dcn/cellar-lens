"""Turn database rows into response bodies."""

from .models import Bottle, Room, Wine, now
from .schemas import BottleOut, LabelPicture, RoomOut, WineOut
from .sommelier.towns import find_town
from .sommelier.window import status

WINE_FIELDS = set(WineOut.model_fields) - {"status", "photo_ids", "label", "town_places"}
BOTTLE_FIELDS = set(BottleOut.model_fields) - {"photo_ids"}


def wine_out(wine: Wine) -> WineOut:
    cut = next((photo for photo in reversed(wine.photos) if photo.label_file), None)
    return WineOut(
        **{name: getattr(wine, name) for name in WINE_FIELDS},
        status=status(now().year, wine.drink_from, wine.peak_from, wine.peak_to, wine.drink_to),
        town_places=find_town(wine.town),
        photo_ids=[photo.id for photo in wine.photos],
        label=cut
        and LabelPicture(
            photo_id=cut.id, version=cut.label_file.removesuffix(".jpg"), quad=cut.quad
        ),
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
