"""Labels read by someone else: one file goes out with the photos, another comes back.

This is how a cellar is filled without an API key. The export is a zip that any
capable assistant, or a patient friend, can read on its own. The reply is JSON.
"""

import io
import json
import zipfile
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Photo, Reading, Shopping, Wine, now
from .photos import cut_out, store, usable
from .schemas import Extras, Known, ReplyIn, ReplyOut, WineIn
from .sommelier.tasting import kept, remember
from .sommelier.text import normalise

GUIDE = Path(__file__).with_name("handoff.md")
# Chats refuse larger files. The labels left out go in the next one.
MAX_BYTES = 24 * 1024 * 1024


def tidy(session: Session, folder: Path) -> None:
    """Forget the photos whose bottles are gone, or were identified by hand."""
    for reading in session.scalars(select(Reading)):
        if not reading.bottles:
            drop(session, reading, folder)
    session.commit()


def drop(session: Session, reading: Reading, folder: Path, keep: str | None = None) -> None:
    session.delete(reading)
    for name in reading.files:
        if name != keep:
            (folder / name).unlink(missing_ok=True)


def lacking(session: Session, wine: Wine, lang: str) -> list[str]:
    if not any(b.opened_at is None and not b.empty for b in wine.bottles):
        return []
    missing = [key for key in ("region", "country", "town", "grapes") if not getattr(wine, key)]
    if wine.value_low is None:
        missing.append("value")
    if kept(session, wine, lang) is None:
        missing.append("tasting")
    if wine.photos and not any(photo.label_file for photo in wine.photos):
        missing.append("quad")
    return missing


def export(session: Session, folder: Path, lang: str, racks: dict[int, dict]) -> bytes:
    """`racks` gives the name and place of each rack."""
    out = io.BytesIO()
    room = MAX_BYTES
    with zipfile.ZipFile(out, "w") as bundle:

        def pack(names: list[str], label: str) -> list[str] | None:
            """Photos are already compressed. None when they do not fit."""
            nonlocal room
            files = [folder / name for name in names if (folder / name).exists()]
            size = sum(file.stat().st_size for file in files)
            if size > room:
                return None
            room -= size
            packed = []
            for i, file in enumerate(files, 1):
                packed.append(f"photos/{label}-{i}.jpg")
                bundle.write(file, packed[-1])
            return packed

        readings, left_out = [], 0
        for reading in session.scalars(select(Reading).order_by(Reading.created_at)):
            photos = pack(reading.files, reading.id)
            if photos is None:
                left_out += 1
                continue
            where = [
                {
                    **racks.get(b.rack_id, {"rack": None}),
                    "row": None if b.row is None else b.row + 1,
                    "column": None if b.col is None else b.col + 1,
                    "state": "drunk" if b.opened_at else "empty" if b.empty else "full",
                }
                for b in reading.bottles
            ]
            readings.append({"id": reading.id, "photos": photos, "bottles": where})

        wines = []
        for wine in session.scalars(select(Wine).order_by(Wine.id)):
            missing = lacking(session, wine, lang)
            photos = (
                pack([wine.photos[-1].filename], f"wine-{wine.id}") if "quad" in missing else []
            )
            if not photos and "quad" in missing:
                missing.remove("quad")
            wines.append(
                {
                    "id": wine.id,
                    **{key: getattr(wine, key) for key in ("producer", "name", "appellation")},
                    **{key: getattr(wine, key) for key in ("region", "country", "town")},
                    **{key: getattr(wine, key) for key in ("vintage", "colour", "grapes")},
                    "peak": [wine.peak_from, wine.peak_to],
                    "full_bottles": sum(b.opened_at is None and not b.empty for b in wine.bottles),
                    "missing": missing,
                    **({"photo": photos[0]} if photos else {}),
                }
            )
        cellar = {
            "format": "cellarlens-export",
            "made_on": now().date().isoformat(),
            "language": lang,
            "readings": readings,
            "readings_left_out": left_out,
            "wines": wines,
        }
        text = json.dumps(cellar, ensure_ascii=False, indent=1)
        bundle.writestr("cellar.json", text, zipfile.ZIP_DEFLATED)
        bundle.writestr("READ-ME-FIRST.md", GUIDE.read_text("utf-8"), zipfile.ZIP_DEFLATED)
    return out.getvalue()


def _key(wine: Wine | WineIn) -> tuple:
    return normalise(wine.producer), normalise(wine.name), wine.vintage, wine.colour


def _find(session: Session, known: Known) -> Wine | None:
    wine = session.get(Wine, known.id)
    return wine if wine and normalise(wine.name) == normalise(known.name) else None


def _fill(session: Session, wine: Wine, extras: Extras) -> bool:
    """Prices and notes. Never replaces what is there."""
    changed = False
    if extras.value and wine.value_low is None:
        wine.value_low, wine.value_high = extras.value.low, extras.value.high
        wine.value_at, wine.value_sources = now(), extras.value.sources
        changed = True
    session.flush()
    for lang, tasting in extras.tasting.items():
        # A note follows the wine: the one on file may describe what it said before.
        if kept(session, wine, lang) is None:
            remember(session, wine, lang, tasting)
            changed = True
    return changed


def apply(session: Session, folder: Path, reply: ReplyIn, write) -> ReplyOut:
    """All or nothing. `write` puts a WineIn into a Wine."""
    count = ReplyOut(bottles=0, added=0, completed=0, skipped=0)
    unused: list[str] = []
    for answer in reply.readings:
        reading = session.get(Reading, answer.id)
        if reading is None or not reading.bottles:
            count.skipped += 1
            continue
        if answer.known:
            wine = _find(session, answer.known)
            if wine is None:
                count.skipped += 1
                continue
        else:
            same = (w for w in session.scalars(select(Wine)) if _key(w) == _key(answer.wine))
            wine = next(same, None)
            if wine is None:
                wine = Wine()
                write(wine, answer.wine)
                session.add(wine)
                session.flush()
                count.added += 1
        full = [b for b in reading.bottles if b.opened_at is None and not b.empty]
        if full and (wine.shopping or any(b.opened_at for b in wine.bottles)):
            # Bought again.
            session.merge(Shopping(wine_id=wine.id, wanted=False, said_at=now()))
        first = reading.files[0] if reading.files else None
        if first and not wine.photos and (folder / first).exists():
            photo = Photo(filename=first)
            _cut(photo, folder, answer.quad)
            wine.photos.append(photo)
            unused += [name for name in reading.files if name != first]
        else:
            unused += reading.files
        for bottle in list(reading.bottles):
            bottle.wine, bottle.reading = wine, None
            count.bottles += 1
        session.delete(reading)
        _fill(session, wine, answer)
    for answer in reply.wines:
        wine = _find(session, answer.known)
        if wine is None:
            count.skipped += 1
            continue
        changed = answer.replace is not None
        if answer.replace:
            write(wine, answer.replace)
        for key in ("region", "country", "town", "grapes"):
            if not getattr(wine, key) and (value := getattr(answer, key)):
                setattr(wine, key, value)
                changed = True
        photo = wine.photos[-1] if wine.photos else None
        if photo and not any(p.label_file for p in wine.photos):
            changed |= _cut(photo, folder, answer.quad)
        changed |= _fill(session, wine, answer)
        count.completed += changed
    session.commit()
    for name in unused:
        (folder / name).unlink(missing_ok=True)
    return count


def _cut(photo: Photo, folder: Path, quad) -> bool:
    file = folder / photo.filename
    if not usable(quad) or not file.exists():
        return False
    photo.quad, photo.label_file = quad, store(folder, cut_out(file.read_bytes(), quad))
    return True
