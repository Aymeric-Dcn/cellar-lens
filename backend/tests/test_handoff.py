import io
import json
import re
import zipfile

import pytest
from cellarlens.handoff import GUIDE
from cellarlens.schemas import ReplyIn

STAGE = {"look": "Ruby", "nose": "Plum", "palate": "Full"}
TASTING = {
    "summary": "Sunny",
    **{age: STAGE for age in ("young", "mature", "old")},
    "ageing": "Slowly",
    "serve_low": 25,
    "serve_high": 16,
    "service": "Large glass",
}
QUAD = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]
WINE = {"producer": "Tempier", "name": "La Tourtine", "colour": "red", "vintage": 2019}


@pytest.fixture
def shoot(client, jpeg):
    def _shoot(slots=(), unplaced=0, photos=1):
        files = [("files", (f"{i}.jpg", jpeg)) for i in range(photos)]
        data = {"slots": json.dumps(slots), "unplaced": unplaced}
        return client.post("/api/readings", files=files, data=data)

    return _shoot


@pytest.fixture
def exported(client):
    def _exported():
        answer = client.get("/api/readings/export?lang=fr")
        bundle = zipfile.ZipFile(io.BytesIO(answer.content))
        return bundle, json.loads(bundle.read("cellar.json"))

    return _exported


@pytest.fixture
def reply(client):
    def _reply(**body):
        return client.post("/api/readings/import", json={"format": "cellarlens-reply", **body})

    return _reply


def slot(rack, row, col):
    return {"rack_id": rack["id"], "row": row, "col": col}


def photos(tmp_path):
    return {file.name for file in (tmp_path / "photos").glob("*.jpg")}


def test_photograph_now_read_later(client, rack, shoot, exported, reply, tmp_path):
    client.post("/api/bottles/unidentified", json={"slots": [slot(rack, 0, 0)]})
    taken = shoot([slot(rack, 0, 0), slot(rack, 2, 3)], unplaced=1, photos=2)
    assert taken.status_code == 201
    reading = taken.json()[0]["reading_id"]
    assert client.get(f"/api/readings/{reading}/1").status_code == 200
    assert client.get(f"/api/readings/{reading}/2").status_code == 404

    bundle, cellar = exported()
    (label,) = cellar["readings"]
    assert label["photos"] == [f"photos/{reading}-1.jpg", f"photos/{reading}-2.jpg"]
    assert set(label["photos"]) < set(bundle.namelist())
    places = [(b["rack"], b["row"], b["column"]) for b in label["bottles"]]
    assert places == [("Left", 1, 1), ("Left", 3, 4), (None, None, None)]

    value = {"low": 40, "high": 60, "sources": [{"url": "https://a.fr", "title": "A"}]}
    answer = {"id": reading, "wine": WINE, "quad": QUAD, "value": value, "tasting": {"fr": TASTING}}
    assert reply(readings=[answer]).json() == {
        "bottles": 3, "added": 1, "completed": 0, "skipped": 0,
    }  # fmt: skip
    cellar = client.get("/api/cellar").json()
    (wine,) = cellar["wines"]
    assert {b["wine_id"] for b in cellar["bottles"]} == {wine["id"]}
    assert {b["reading_id"] for b in cellar["bottles"]} == {None}
    assert wine["worth"] == 50 and wine["label"]["quad"] == QUAD
    note = client.get(f"/api/wines/{wine['id']}/tasting?lang=fr").json()
    assert (note["serve_low"], note["serve_high"]) == (16, 20)
    # The first photo and its label. The other one is gone.
    assert len(photos(tmp_path)) == 2
    # Once more changes nothing.
    assert reply(readings=[answer]).json()["skipped"] == 1
    assert len(client.get("/api/cellar").json()["wines"]) == 1


def test_a_wine_already_there_takes_the_bottles(client, add, rack, shoot, reply):
    wine, (old,) = add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    client.post(f"/api/bottles/{old['id']}/open", json={})
    first = shoot([slot(rack, 1, 1)]).json()[0]["reading_id"]
    second = shoot([slot(rack, 1, 2)]).json()[0]["reading_id"]
    stale = {"id": first, "known": {"id": wine["id"], "name": "Another"}}
    assert reply(readings=[stale]).json()["skipped"] == 1
    twin = {"name": "BANDOL", "colour": "red", "vintage": 2018}
    done = reply(
        readings=[
            {"id": first, "known": {"id": wine["id"], "name": "Bandol"}},
            {"id": second, "wine": twin},
        ]
    ).json()
    assert (done["bottles"], done["added"]) == (2, 0)
    (after,) = client.get("/api/cellar").json()["wines"]
    assert after["photo_ids"] and not after["to_buy"]


def test_blanks_are_filled_and_nothing_else(client, add, rack, exported, reply):
    wine, _ = add("Bandol", slots=[(0, 0)], rack_id=rack["id"], region="Sud")
    add("Drunk long ago")
    _, cellar = exported()
    assert cellar["wines"][0]["missing"] == ["country", "town", "grapes", "value", "tasting"]
    assert cellar["wines"][1]["missing"] == []
    known = {"id": wine["id"], "name": "Bandol"}
    extra = {"known": known, "region": "Provence", "country": "France", "tasting": {"fr": TASTING}}
    assert reply(wines=[extra]).json()["completed"] == 1
    assert reply(wines=[extra]).json()["completed"] == 0
    after = client.get("/api/cellar").json()["wines"][0]
    assert (after["region"], after["country"]) == ("Sud", "France")
    assert exported()[1]["wines"][0]["missing"] == ["town", "grapes", "value"]


def test_a_placeholder_is_replaced(client, add, rack, reply):
    wine, _ = add("Rouge", slots=[(0, 0)], rack_id=rack["id"], appellation="", colour="white")
    known = {"id": wine["id"], "name": "Rouge"}
    answer = {"known": known, "replace": {**WINE, "town": "Le Castellet"}, "region": "Provence"}
    assert reply(wines=[answer]).json()["completed"] == 1
    (after,) = client.get("/api/cellar").json()["wines"]
    named = (after["producer"], after["name"], after["colour"], after["vintage"])
    assert named == ("Tempier", "La Tourtine", "red", 2019)
    assert (after["town"], after["region"]) == ("Le Castellet", "Provence")
    assert reply(wines=[answer]).json()["skipped"] == 1


def test_a_label_not_cut_out_yet_goes_along(client, add, rack, exported, reply, jpeg):
    wine, _ = add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    client.post("/api/photos", files={"file": ("a.jpg", jpeg)}, data={"wine_id": wine["id"]})
    bundle, cellar = exported()
    assert cellar["wines"][0]["photo"] in bundle.namelist()
    reply(wines=[{"known": {"id": wine["id"], "name": "Bandol"}, "quad": QUAD}])
    assert client.get("/api/cellar").json()["wines"][0]["label"]["quad"] == QUAD


def test_photos_are_forgotten_when_not_needed(client, add, rack, shoot, exported, tmp_path):
    a, b, c = (shoot([slot(rack, 0, i)]).json()[0] for i in range(3))
    client.delete(f"/api/readings/{a['reading_id']}")
    client.delete(f"/api/bottles/{b['id']}")
    add("Bandol", slots=[(0, 2)], rack_id=rack["id"])
    assert exported()[1]["readings"] == []
    assert photos(tmp_path) == set()
    # The bottle of the first photo is still in its slot.
    assert [x["id"] for x in client.get("/api/cellar").json()["bottles"]] == [a["id"], c["id"]]


def test_a_new_photo_replaces_the_old_one(rack, shoot, exported, tmp_path):
    shoot([slot(rack, 0, 0)])
    again = shoot([slot(rack, 0, 0)]).json()[0]["reading_id"]
    assert [r["id"] for r in exported()[1]["readings"]] == [again]
    assert len(photos(tmp_path)) == 1


def test_what_cannot_be_photographed(client, add, rack, shoot, tmp_path):
    add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    assert shoot([slot(rack, 0, 0)]).status_code == 409
    assert shoot([slot(rack, 9, 9)]).status_code == 422
    assert shoot([]).status_code == 422
    assert photos(tmp_path) == set()


def test_large_exports_are_split(rack, shoot, exported, monkeypatch, tmp_path):
    shoot([slot(rack, 0, 0)])
    shoot([slot(rack, 0, 1)])
    size = next((tmp_path / "photos").glob("*.jpg")).stat().st_size
    monkeypatch.setattr("cellarlens.handoff.MAX_BYTES", size)
    cellar = exported()[1]
    assert (len(cellar["readings"]), cellar["readings_left_out"]) == (1, 1)


def test_a_bad_reply_changes_nothing(client, rack, shoot, reply):
    reading = shoot([slot(rack, 0, 0)]).json()[0]["reading_id"]
    good = {"id": reading, "wine": WINE}
    assert reply(readings=[good, {"id": "x"}]).status_code == 422
    assert client.post("/api/readings/import", json={"wines": []}).status_code == 422
    assert client.get("/api/cellar").json()["wines"] == []


def test_the_example_in_the_guide_is_valid():
    example = re.search(r"```json\n(.*?)```", GUIDE.read_text("utf-8"), re.S)[1]
    assert len(ReplyIn.model_validate_json(example).readings) == 2


def test_a_bottle_drunk_before_its_label_was_read(client, rack, shoot, exported, reply):
    (bottle,) = shoot([slot(rack, 0, 0)]).json()
    client.post(f"/api/bottles/{bottle['id']}/open", json={"keep": True})
    (label,) = exported()[1]["readings"]
    assert [b["state"] for b in label["bottles"]] == ["drunk", "empty"]
    assert reply(readings=[{"id": label["id"], "wine": WINE}]).json()["bottles"] == 2
    assert client.get("/api/cellar").json()["wines"][0]["to_buy"] is True
