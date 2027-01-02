"""Database tables.

A Wine is what the label says. A Bottle is one physical bottle of that wine,
sitting in one slot of one rack (or not placed yet).
"""

from datetime import UTC, datetime

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Rack(Base):
    __tablename__ = "racks"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    rows: Mapped[int]
    cols: Mapped[int]
    # Odd rows are shifted by half a slot, as in stacked or diamond racks.
    staggered: Mapped[bool] = mapped_column(default=False)
    # Real dimensions. The camera view depends on them.
    slot_w_mm: Mapped[float] = mapped_column(default=100)
    slot_h_mm: Mapped[float] = mapped_column(default=100)
    marker_mm: Mapped[float] = mapped_column(default=50)
    # Which cellar it belongs to: "" is the main one, others are named (a wine fridge...).
    place: Mapped[str] = mapped_column(String(60), default="")
    # wood | terracotta | shelf (standing bottles) | pile (lying loose) | cabinet (wine fridge)
    material: Mapped[str] = mapped_column(String(16), default="wood")
    # [row, col] places without a slot: niches, a missing block...
    missing: Mapped[list[list[int]]] = mapped_column(JSON, default=list)
    # Four empty slots covered by the camera markers, or null when they are beside the rack.
    marker_slots: Mapped[list[list[int]] | None] = mapped_column(JSON)
    # Placement in the 3D view, in metres and degrees.
    x: Mapped[float] = mapped_column(default=0)
    y: Mapped[float] = mapped_column(default=0)
    z: Mapped[float] = mapped_column(default=0)
    rotation: Mapped[float] = mapped_column(default=0)


class Wine(Base):
    __tablename__ = "wines"

    id: Mapped[int] = mapped_column(primary_key=True)
    producer: Mapped[str] = mapped_column(String(160), default="")
    name: Mapped[str] = mapped_column(String(200))
    appellation: Mapped[str] = mapped_column(String(160), default="")
    region: Mapped[str] = mapped_column(String(120), default="")
    country: Mapped[str] = mapped_column(String(80), default="")
    # Where the estate is, to place it on the map: "Bergheim", or "Fargues (33)".
    town: Mapped[str] = mapped_column(String(80), default="")
    vintage: Mapped[int | None]
    colour: Mapped[str] = mapped_column(String(16))
    style: Mapped[str] = mapped_column(String(24))
    grapes: Mapped[list[str]] = mapped_column(JSON, default=list)
    price: Mapped[float | None]
    drink_from: Mapped[int]
    peak_from: Mapped[int]
    peak_to: Mapped[int]
    drink_to: Mapped[int]
    # appellation | style | ai | manual
    window_source: Mapped[str] = mapped_column(String(16))
    notes: Mapped[str] = mapped_column(Text, default="")
    # What a bottle sells for today, found on the web. `price` is what was paid.
    value_low: Mapped[float | None]
    value_high: Mapped[float | None]
    value_at: Mapped[datetime | None]
    value_sources: Mapped[list[dict[str, str]]] = mapped_column(JSON, default=list)
    # Look-alikes someone said are other wines, so nobody is asked twice.
    not_same: Mapped[list[int]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(default=now)

    bottles: Mapped[list["Bottle"]] = relationship(
        back_populates="wine", cascade="all, delete-orphan"
    )
    photos: Mapped[list["Photo"]] = relationship(
        back_populates="wine", cascade="all, delete-orphan"
    )
    shopping: Mapped["Shopping | None"] = relationship(cascade="all, delete-orphan")

    @property
    def to_buy(self) -> bool:
        """Asked for, or drunk since the last time someone settled it. Old empties do not count."""
        if self.shopping and self.shopping.wanted:
            return True
        since = self.shopping.said_at if self.shopping else datetime.min
        return any(b.opened_at and not b.empty and b.opened_at > since for b in self.bottles)

    @property
    def worth(self) -> float | None:
        """Today's value if known, else the price paid: an old bargain can be precious now."""
        if self.value_low is not None and self.value_high is not None:
            return (self.value_low + self.value_high) / 2
        return self.price


class Bottle(Base):
    __tablename__ = "bottles"
    __table_args__ = (
        # One bottle per slot, among the bottles still in the cellar.
        Index(
            "one_bottle_per_slot",
            "rack_id",
            "row",
            "col",
            unique=True,
            sqlite_where=text("opened_at IS NULL AND rack_id IS NOT NULL"),
        ),
        CheckConstraint(
            "(rack_id IS NULL) = (row IS NULL) AND (row IS NULL) = (col IS NULL)",
            name="slot_is_complete",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # Null while nobody has read the label yet.
    wine_id: Mapped[int | None] = mapped_column(ForeignKey("wines.id", ondelete="CASCADE"))
    rack_id: Mapped[int | None] = mapped_column(ForeignKey("racks.id"))
    row: Mapped[int | None]
    col: Mapped[int | None]
    added_at: Mapped[datetime] = mapped_column(default=now)
    opened_at: Mapped[datetime | None]
    rating: Mapped[int | None]
    tasting_note: Mapped[str] = mapped_column(Text, default="")
    # Colours seen on this very bottle: {"capsule": "#rrggbb", "glass": "#rrggbb"}
    look: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    # Stored with its base towards the room.
    flipped: Mapped[bool] = mapped_column(default=False)
    # Kept as a souvenir: shown in the cellar, never counted or suggested.
    empty: Mapped[bool] = mapped_column(default=False)

    # Its label is photographed, and waits for someone to read it.
    reading_id: Mapped[str | None] = mapped_column(ForeignKey("readings.id", ondelete="SET NULL"))

    wine: Mapped[Wine | None] = relationship(back_populates="bottles")
    reading: Mapped["Reading | None"] = relationship(back_populates="bottles")
    photos: Mapped[list["Photo"]] = relationship(
        back_populates="bottle", cascade="all, delete-orphan"
    )


class Reading(Base):
    """Photos of a label nobody has read yet, and the bottles that carry it."""

    __tablename__ = "readings"

    # Random, so that a reply that comes late never lands on another label.
    id: Mapped[str] = mapped_column(String(12), primary_key=True)
    files: Mapped[list[str]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(default=now)

    bottles: Mapped[list[Bottle]] = relationship(back_populates="reading", order_by=Bottle.id)


class Photo(Base):
    """A label photo belongs to a wine, a place photo to one bottle."""

    __tablename__ = "photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    wine_id: Mapped[int | None] = mapped_column(ForeignKey("wines.id", ondelete="CASCADE"))
    bottle_id: Mapped[int | None] = mapped_column(ForeignKey("bottles.id", ondelete="CASCADE"))
    filename: Mapped[str] = mapped_column(String(64))
    # Corners of the label in the photo, from 0 to 1, clockwise from its top left,
    # and the label itself, cut out and straightened.
    quad: Mapped[list[list[float]] | None] = mapped_column(JSON)
    label_file: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(default=now)

    wine: Mapped[Wine | None] = relationship(back_populates="photos")
    bottle: Mapped[Bottle | None] = relationship(back_populates="photos")

    @property
    def files(self) -> list[str]:
        return [name for name in (self.filename, self.label_file) if name]


class Room(Base):
    """The room around the racks. There is at most one, with id 1.

    The origin is on the floor, at the middle of the back wall's racks.
    """

    __tablename__ = "rooms"

    id: Mapped[int] = mapped_column(primary_key=True)
    width: Mapped[float]
    depth: Mapped[float]
    height: Mapped[float]
    # Picture files by surface: floor, ceiling, terracotta
    surfaces: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    # A Gaussian splat of the real room, already in the coordinates above.
    scan_file: Mapped[str | None] = mapped_column(String(64))
    scanned_at: Mapped[datetime | None]
    # [{"kind": "demijohn", "x": 0.4, "z": 0.6, "height": 0.5}]
    decor: Mapped[list[dict]] = mapped_column(JSON, default=list)


class DishProfile(Base):
    """A dish the AI already described, so it is only asked once."""

    __tablename__ = "dish_profiles"

    dish: Mapped[str] = mapped_column(String(200), primary_key=True)
    weights: Mapped[dict[str, float]] = mapped_column(JSON)


class Discovery(Base):
    """Wines to buy next, found on the web for one wine of the cellar."""

    __tablename__ = "discoveries"

    wine_id: Mapped[int] = mapped_column(
        ForeignKey("wines.id", ondelete="CASCADE"), primary_key=True
    )
    found_at: Mapped[datetime] = mapped_column(default=now)
    finds: Mapped[list[dict]] = mapped_column(JSON)


class TastingNote(Base):
    """What a sommelier would say of a wine, written once per language."""

    __tablename__ = "tasting_notes"

    wine_id: Mapped[int] = mapped_column(
        ForeignKey("wines.id", ondelete="CASCADE"), primary_key=True
    )
    lang: Mapped[str] = mapped_column(String(2), primary_key=True)
    # What was described. The note is out of date once the wine says something else.
    subject: Mapped[str] = mapped_column(Text)
    note: Mapped[dict] = mapped_column(JSON)


class Shopping(Base):
    """What someone said about buying a wine again. Otherwise, drinking it is asking."""

    __tablename__ = "shopping"

    wine_id: Mapped[int] = mapped_column(
        ForeignKey("wines.id", ondelete="CASCADE"), primary_key=True
    )
    wanted: Mapped[bool]
    said_at: Mapped[datetime] = mapped_column(default=now)


class Once(Base):
    """Changes already made, so that a phone unsure of its signal can safely send them again."""

    __tablename__ = "once"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    done_at: Mapped[datetime] = mapped_column(default=now)
