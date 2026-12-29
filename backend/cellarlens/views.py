"""Turn database rows into response bodies."""

from .models import Bottle, Wine, now
from .schemas import BottleOut, WineOut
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
