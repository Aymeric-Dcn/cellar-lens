"""Cutting the label out of its photo."""

import base64
import io

from cellarlens.importer import load
from cellarlens.photos import cut_out, usable
from PIL import Image

SQUARE = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]


def photo():
    """A grey picture with a label in the middle: white above, red below."""
    image = Image.new("RGB", (200, 200), "grey")
    image.paste("white", (50, 50, 150, 100))
    image.paste("red", (50, 100, 150, 150))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=95)
    return out.getvalue()


def colours(jpeg):
    image = Image.open(io.BytesIO(jpeg))
    middle = image.width // 2
    return [image.getpixel((middle, int(image.height * y)))[1] > 128 for y in (0.2, 0.8)]


def test_the_first_corner_decides_which_way_is_up():
    assert colours(cut_out(photo(), SQUARE)) == [True, False]
    assert colours(cut_out(photo(), SQUARE[2:] + SQUARE[:2])) == [False, True]


def test_impossible_corners_are_refused():
    assert usable(SQUARE)
    assert not usable(None)
    assert not usable(SQUARE[::-1])  # Would come out mirrored.
    assert not usable([[0.5, 0.5]] * 4)
    assert not usable([[0, 0], [3, 0], [3, 1], [0, 1]])


def test_label_goes_with_its_photo(client, ai, add, tmp_path):
    wine, _ = add()
    files = {"file": ("a.jpg", photo())}
    client.post("/api/photos", files=files, data={"wine_id": wine["id"]})
    (kept,) = client.get("/api/cellar").json()["wines"]
    assert kept["label"] is None
    url = f"/api/photos/{kept['photo_ids'][0]}/label"
    assert client.get(url).status_code == 404

    found = client.put(url, json={}).json()["label"]
    assert found["quad"][0] == [0.1, 0.2]
    moved = client.put(url, json={"quad": SQUARE}).json()["label"]
    assert moved["version"] != found["version"]
    assert colours(client.get(url).content) == [True, False]
    assert client.put(url, json={"quad": SQUARE[::-1]}).status_code == 422
    assert len(list(tmp_path.rglob("*.jpg"))) == 2
    client.delete(f"/api/wines/{wine['id']}")
    assert not list(tmp_path.rglob("*.jpg"))


def test_ai_reading_says_where_the_label_is(client, ai):
    read = client.post("/api/labels/read", files={"files": ("a.jpg", photo())}).json()
    assert read["quad"][2] == [0.9, 0.8]
    ai.label.corners = [1, 2, 3]
    read = client.post("/api/labels/read", files={"files": ("a.jpg", photo())}).json()
    assert read["quad"] is None


def test_labels_can_be_imported_afterwards(client, add, tmp_path):
    add("Bandol", producer="Tempier")
    label = {"producer": "Tempier", "name": "Bandol", "vintage": 2018, "quad": SQUARE}
    label["image"] = base64.b64encode(photo()).decode()
    plan = {"labels": [label, {**label, "name": "Unknown"}]}
    for _ in range(2):  # The second time, the wine already has its photo.
        load(client, plan, tmp_path)
    (wine,) = client.get("/api/cellar").json()["wines"]
    assert len(wine["photo_ids"]) == 1
    assert wine["label"]["quad"] == SQUARE
