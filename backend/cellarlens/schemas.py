"""Request and response bodies."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from .ai.base import Tasting
from .sommelier.recommend import Occasion
from .sommelier.window import Colour, Status, Style


class FromORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RackIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    place: str = Field("", max_length=60)
    rows: int = Field(ge=1, le=40)
    cols: int = Field(ge=1, le=40)
    staggered: bool = False
    slot_w_mm: float = Field(100, ge=60, le=400)
    # Standing bottles need a tall slot.
    slot_h_mm: float = Field(100, ge=60, le=800)
    marker_mm: float = Field(50, ge=20, le=200)
    x: float = Field(0, ge=-50, le=50)
    y: float = Field(0, ge=0, le=10)
    z: float = Field(0, ge=-50, le=50)
    rotation: float = Field(0, ge=-360, le=360)
    material: Literal["wood", "terracotta", "shelf", "pile", "cabinet"] = "wood"
    missing: list[tuple[int, int]] = Field(default_factory=list, max_length=1600)
    # Top left, top right, bottom right, bottom left.
    marker_slots: list[tuple[int, int]] | None = Field(None, min_length=4, max_length=4)

    @model_validator(mode="after")
    def places_exist(self):
        for row, col in [*self.missing, *(self.marker_slots or [])]:
            if not (0 <= row < self.rows and 0 <= col < self.cols):
                raise ValueError("This place is outside the rack")
        return self


class RackOut(RackIn, FromORM):
    id: int


class WindowIn(BaseModel):
    drink_from: int = Field(ge=1800, le=2300)
    peak_from: int = Field(ge=1800, le=2300)
    peak_to: int = Field(ge=1800, le=2300)
    drink_to: int = Field(ge=1800, le=2300)

    @model_validator(mode="after")
    def in_order(self):
        years = [self.drink_from, self.peak_from, self.peak_to, self.drink_to]
        if years != sorted(years):
            raise ValueError("The drinking window years must be in order")
        return self


class WineIn(BaseModel):
    producer: str = Field("", max_length=160)
    name: str = Field(min_length=1, max_length=200)
    appellation: str = Field("", max_length=160)
    region: str = Field("", max_length=120)
    country: str = Field("", max_length=80)
    # Left out, it stays as it was.
    town: str | None = Field(None, max_length=80)
    vintage: int | None = Field(None, ge=1800, le=2100)
    colour: Colour
    # Both are worked out from the appellation when left out.
    style: Style | None = None
    window: WindowIn | None = None
    grapes: list[str] = Field(default_factory=list, max_length=20)
    price: float | None = Field(None, ge=0, le=1_000_000)
    notes: str = Field("", max_length=4000)
    # The AI's ageing guess, used only for appellations we do not know.
    ai_ageing: tuple[int, int] | None = None


Corner = Annotated[list[float], Field(min_length=2, max_length=2)]
Quad = Annotated[list[Corner], Field(min_length=4, max_length=4)]


class LabelPicture(BaseModel):
    """The label cut out of a photo, to stick on the bottle."""

    photo_id: int
    # Changes with the cut, so browsers can cache it for good.
    version: str
    quad: Quad


class CropIn(BaseModel):
    # Null asks the AI to find the label.
    quad: Quad | None = None


class TownPlace(BaseModel):
    at: tuple[float, float]
    country: str
    area: str


class TownsIn(BaseModel):
    """Towns found by other means, one per estate."""

    towns: dict[str, str] = Field(max_length=2000)


class WineOut(FromORM):
    id: int
    producer: str
    name: str
    appellation: str
    region: str
    country: str
    town: str
    # Every town of that name.
    town_places: list[TownPlace]
    vintage: int | None
    colour: Colour
    style: Style
    grapes: list[str]
    price: float | None
    drink_from: int
    peak_from: int
    peak_to: int
    drink_to: int
    window_source: str
    notes: str
    status: Status
    value_low: float | None
    value_high: float | None
    value_at: datetime | None
    value_sources: list[dict[str, str]]
    worth: float | None
    # On the shopping list.
    to_buy: bool
    photo_ids: list[int]
    label: LabelPicture | None
    not_same: list[int]


class Slot(BaseModel):
    rack_id: int
    row: int = Field(ge=0)
    col: int = Field(ge=0)


class BottlesIn(BaseModel):
    """Add bottles of a wine: one per slot, plus some not placed yet."""

    wine_id: int
    slots: list[Slot] = Field(default_factory=list, max_length=200)
    unplaced: int = Field(0, ge=0, le=200)


HexColour = Annotated[str, Field(pattern="^#[0-9a-fA-F]{6}$")]


class Look(BaseModel):
    capsule: HexColour | None = None
    glass: HexColour | None = None


class UnidentifiedIn(BaseModel):
    """Bottles seen in the rack whose label nobody has read yet."""

    slots: list[Slot] = Field(min_length=1, max_length=1600)
    look: Look = Look()
    flipped: bool = False
    empty: bool = False


class EmptyIn(BaseModel):
    bottle_ids: list[int] = Field(min_length=1, max_length=1600)
    empty: bool


class MoveIn(BaseModel):
    slot: Slot | None


class OpenIn(BaseModel):
    rating: int | None = Field(None, ge=1, le=5)
    tasting_note: str = Field("", max_length=4000)
    # Keep the empty bottle where it was, as a souvenir.
    keep: bool = False
    # When it was, for a phone that had no signal at the time.
    at: AwareDatetime | None = None


class BottleOut(FromORM):
    id: int
    wine_id: int | None
    rack_id: int | None
    row: int | None
    col: int | None
    added_at: datetime
    opened_at: datetime | None
    rating: int | None
    tasting_note: str
    look: Look
    flipped: bool
    empty: bool
    # Its label is photographed and waits to be read.
    reading_id: str | None
    photo_ids: list[int]


class Decor(BaseModel):
    kind: Literal["demijohn", "wicker"]
    x: float = Field(ge=-50, le=50)
    z: float = Field(ge=-50, le=50)
    height: float = Field(gt=0, le=3)


class RoomIn(BaseModel):
    """In metres, from the middle of the back wall."""

    width: float = Field(gt=0, le=50)
    depth: float = Field(gt=0, le=50)
    height: float = Field(gt=0, le=10)
    decor: list[Decor] = Field(default_factory=list, max_length=50)


class RoomOut(RoomIn):
    # Changes with the picture, so browsers can cache it for good.
    surfaces: dict[str, str]
    scan: str | None
    # Bottles added later are not in the scan, so the app draws them over it.
    scanned_at: datetime | None


class CellarOut(BaseModel):
    """Everything the app needs, in one snapshot it can keep offline."""

    year: int
    racks: list[RackOut]
    wines: list[WineOut]
    bottles: list[BottleOut]
    room: RoomOut | None


class LabelOut(BaseModel):
    """A draft for the user to check, never saved as is."""

    wine: WineIn
    window: WindowIn
    window_source: str
    style: Style
    confidence: Literal["low", "medium", "high"]
    # Where the label is in the first photo.
    quad: Quad | None


class RecommendIn(BaseModel):
    dish: str = Field("", max_length=200)
    colours: list[Colour] = Field(default_factory=list)
    max_price: float | None = Field(None, ge=0)
    occasion: Occasion = "everyday"


class OtherWine(BaseModel):
    other_id: int


class ValueIn(BaseModel):
    """A value found by other means. Without a source, it is an estimate."""

    low: float = Field(gt=0, le=1_000_000)
    high: float = Field(gt=0, le=1_000_000)
    sources: list[dict[str, str]] = Field(default_factory=list, max_length=4)

    @model_validator(mode="after")
    def in_order(self):
        if self.low > self.high:
            raise ValueError("The lowest price comes first")
        if any(not s.get("url", "").startswith("https://") for s in self.sources):
            raise ValueError("Sources are https links")
        return self


class Known(BaseModel):
    """A wine already in the cellar. The name tells a stale number from a right one."""

    id: int
    name: str


class Extras(BaseModel):
    """What a wine may still lack. Only blanks are filled."""

    quad: Quad | None = None
    value: ValueIn | None = None
    tasting: dict[Literal["fr", "en"], Tasting] = Field(default_factory=dict)


class ReadingReply(Extras):
    """What one label says: a wine already there, or a new one."""

    id: str
    known: Known | None = None
    wine: WineIn | None = None

    @model_validator(mode="after")
    def one_answer(self):
        if (self.known is None) == (self.wine is None):
            raise ValueError("Give either known or wine")
        return self


class WineReply(Extras):
    known: Known
    # The whole entry again, for one that was wrong or only a placeholder.
    replace: WineIn | None = None
    region: str = Field("", max_length=120)
    country: str = Field("", max_length=80)
    town: str = Field("", max_length=80)
    grapes: list[str] = Field(default_factory=list, max_length=20)


class ReplyIn(BaseModel):
    """The file that comes back from whoever read the export."""

    format: Literal["cellarlens-reply"]
    readings: list[ReadingReply] = Field(default_factory=list, max_length=2000)
    wines: list[WineReply] = Field(default_factory=list, max_length=5000)


class ReplyOut(BaseModel):
    bottles: int
    # Wines that were not in the cellar.
    added: int
    completed: int
    # Answers about something that is not there any more.
    skipped: int


class CompletionOut(BaseModel):
    running: bool
    done: int
    total: int
    # Wines without a reliable price.
    not_found: list[int]
    # Stopped after several errors in a row.
    failed: bool


class ComparisonOut(BaseModel):
    same: bool
    reason: str


class FindOut(BaseModel):
    """A wine that is not in the cellar."""

    kind: str
    producer: str
    name: str
    appellation: str
    region: str
    country: str
    colour: Colour
    low: float | None
    high: float | None
    why_fr: str
    why_en: str
    source: dict[str, str]


class DiscoveryOut(BaseModel):
    found_at: datetime
    finds: list[FindOut]


class ShoppingIn(BaseModel):
    wanted: bool


class DishOut(BaseModel):
    en: str
    fr: str
    classic: bool


class SuggestionOut(BaseModel):
    wine_id: int
    bottle_ids: list[int]
    score: float
    pairing: float | None
    status: Status
    reasons: list[str]


class RecommendOut(BaseModel):
    # None when no dish was given, False when we could not make sense of it.
    dish_understood: bool | None
    dish_labels_en: list[str]
    dish_labels_fr: list[str]
    dish_source: Literal["rules", "ai"] | None
    suggestions: list[SuggestionOut]
    held_back: list[SuggestionOut]
    over_budget: int
    too_young: int
