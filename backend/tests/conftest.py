import io

import pytest
from cellarlens.ai.base import AIError, Comparison, DishStyles, LabelReading, Stage, Tasting, Value
from cellarlens.config import Settings
from cellarlens.main import create_app
from fastapi.testclient import TestClient
from PIL import Image


class FakeAI:
    """Answers what the test tells it to, and counts the calls."""

    name = "fake"
    can_value = True

    def __init__(self):
        self.label = LabelReading(
            is_wine_label=True,
            producer="Domaine Tempier",
            name="Bandol",
            appellation="Bandol",
            region="Provence",
            country="France",
            town="83330 Le Castellet",
            vintage=2019,
            colour="red",
            grapes=["Mourvèdre"],
            ageing_min_years=5,
            ageing_max_years=20,
            confidence="high",
            corners=[100, 200, 900, 200, 900, 800, 100, 800],
        )
        self.broken = False
        self.found = Value(80, 120, [{"url": "https://example.com", "title": "Shop"}])
        self.finds = []
        self.tastings = []
        self.dish_calls = 0

    def read_label(self, photos):
        if self.broken:
            raise AIError("down")
        return self.label

    def compare(self, photos, first, second):
        self.compared = (len(photos), first, second)
        if self.broken:
            raise AIError("down")
        return Comparison(same=True, reason="Même étiquette")

    def find_label(self, photo):
        if self.broken:
            raise AIError("down")
        return self.label.quad

    def value(self, wine):
        self.asked = wine
        if self.broken:
            raise AIError("down")
        return self.found

    def taste(self, wine, details, peak, language):
        self.tastings.append((wine, details, peak, language))
        if self.broken:
            raise AIError("down")
        stages = {s: Stage(look=s, nose=s, palate=s) for s in ("young", "mature", "old")}
        words = {"summary": language, "ageing": "Slowly", "service": "Large glass"}
        return Tasting(**stages, **words, serve_low=18, serve_high=-3)

    def discover(self, wine, details, owned):
        self.asked, self.owned = (wine, details), owned
        if self.broken:
            raise AIError("down")
        return self.finds

    def describe_dish(self, dish):
        self.dish_calls += 1
        if self.broken:
            raise AIError("down")
        styles = dict.fromkeys(DishStyles.model_fields, 0.1)
        return DishStyles(**{**styles, "is_food": True, "red_full": 1.4})


@pytest.fixture
def ai():
    return FakeAI()


@pytest.fixture
def make_client(tmp_path):
    def make(ai=None, **settings):
        values = {"data_dir": tmp_path, "static_dir": tmp_path / "none", "ai_provider": "none"}
        return TestClient(create_app(Settings(_env_file=None, **{**values, **settings}), ai=ai))

    return make


@pytest.fixture
def client(make_client, ai):
    return make_client(ai=ai)


@pytest.fixture
def rack(client):
    return client.post("/api/racks", json={"name": "Left", "rows": 3, "cols": 4}).json()


@pytest.fixture
def add(client):
    """Add a wine, with bottles in the given slots."""

    def _add(name="Bandol", colour="red", slots=(), rack_id=None, **extra):
        body = {"name": name, "appellation": name, "colour": colour, "vintage": 2018, **extra}
        wine = client.post("/api/wines", json=body).json()
        bottles = []
        if slots:
            places = [{"rack_id": rack_id, "row": r, "col": c} for r, c in slots]
            answer = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": places})
            assert answer.status_code == 201, answer.text
            bottles = answer.json()
        return wine, bottles

    return _add


@pytest.fixture
def jpeg():
    image = Image.new("RGB", (40, 60), "maroon")
    exif = image.getexif()
    exif[0x010E] = "secret location"
    out = io.BytesIO()
    image.save(out, "JPEG", exif=exif)
    return out.getvalue()
