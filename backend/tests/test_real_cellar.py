"""Niches, bottles to identify, the room, and upgrading an older database."""

import gzip
import sqlite3

import pytest
from cellarlens.importer import load

PLAN = {
    "room": {"width": 1.3, "depth": 2.4, "height": 2, "surfaces": {"floor": "floor.jpg"}},
    "legend": {"K": {"capsule": "#1d1d22"}, "z": {"glass": "#101010", "flipped": True}},
    "racks": [{"name": "Left", "material": "terracotta", "map": ["KK.", "z  "]}],
}


@pytest.fixture
def real(client, jpeg, tmp_path):
    (tmp_path / "floor.jpg").write_bytes(jpeg)
    assert load(client, PLAN, tmp_path) == 3
    return client.get("/api/cellar").json()


def test_import_from_a_drawing(client, real):
    (rack,) = real["racks"]
    assert (rack["rows"], rack["cols"], rack["missing"]) == (2, 3, [[1, 1], [1, 2]])
    assert [b["flipped"] for b in real["bottles"]] == [False, False, True]
    assert {b["wine_id"] for b in real["bottles"]} == {None}
    assert client.get("/api/room/floor").headers["content-type"] == "image/jpeg"
    assert client.get("/api/room/ceiling").status_code == 404


def test_adding_racks_leaves_the_rest_alone(client, real, add, tmp_path):
    rack = real["racks"][0]
    wine, _ = add()
    slot = {"rack_id": rack["id"], "row": 0, "col": 0}
    client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [slot]})
    niche = {"name": "Niche", "material": "shelf", "slot_h_mm": 500, "map": ["K."]}
    room = {"width": 1.3, "depth": 2.4, "height": 2}
    room["decor"] = [{"kind": "demijohn", "x": 0.4, "z": 0.6, "height": 0.5}]
    more = {"room": room, "legend": PLAN["legend"], "racks": [*PLAN["racks"], niche]}
    assert load(client, more, tmp_path) == 1
    after = client.get("/api/cellar").json()
    assert [r["name"] for r in after["racks"]] == ["Left", "Niche"]
    assert after["bottles"][0]["wine_id"] == wine["id"]
    assert len(after["bottles"]) == 4
    assert after["room"]["surfaces"].keys() == {"floor"}
    assert after["room"]["decor"][0]["kind"] == "demijohn"


def test_scan_is_checked_and_replaced(client, real, tmp_path):
    good = gzip.compress(b"NGSP" + bytes(12))
    for bad in (b"NGSP", gzip.compress(b"nope"), good[:6]):
        assert client.put("/api/room/scan", files={"file": ("a.spz", bad)}).status_code == 415
    assert client.get("/api/room/scan").status_code == 404
    for _ in range(2):
        room = client.put("/api/room/scan", files={"file": ("a.spz", good)}).json()
    assert room["scanned_at"] >= real["bottles"][-1]["added_at"]
    assert client.get("/api/room/scan").content == good
    assert len(list((tmp_path / "photos").glob("*.spz"))) == 1


def test_niches_hold_no_bottle(client, real, add):
    rack = real["racks"][0]
    wine, _ = add()
    niche = {"rack_id": rack["id"], "row": 1, "col": 1}
    answer = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [niche]})
    assert answer.status_code == 422
    body = {**rack, "missing": [[0, 0]]}
    assert client.put(f"/api/racks/{rack['id']}", json=body).status_code == 409


def test_identifying_keeps_the_same_bottle(client, real, add):
    rack = real["racks"][0]
    before = real["bottles"][0]
    wine, _ = add()
    slots = [{"rack_id": rack["id"], "row": 0, "col": c} for c in (0, 2)]
    bottles = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": slots}).json()
    assert bottles[0]["id"] == before["id"]
    assert bottles[0]["look"]["capsule"] == "#1d1d22"
    # Once identified, the slot is taken for good.
    again = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": slots[:1]})
    assert again.status_code == 409
    twice = [{"rack_id": rack["id"], "row": 0, "col": 1}] * 2
    double = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": twice})
    assert double.status_code == 409


def test_unidentified_bottles_stay_out_of_suggestions(client, real):
    assert client.post("/api/recommend", json={"dish": "steak"}).json()["suggestions"] == []
    assert client.get("/api/export.csv").status_code == 200


def test_upgrades_a_database_from_the_first_version(make_client, tmp_path):
    db = sqlite3.connect(tmp_path / "cellar.db")
    db.executescript("""
        CREATE TABLE racks (id INTEGER PRIMARY KEY, name VARCHAR(80) NOT NULL,
          rows INTEGER NOT NULL, cols INTEGER NOT NULL, staggered BOOLEAN NOT NULL,
          slot_w_mm FLOAT NOT NULL, slot_h_mm FLOAT NOT NULL, marker_mm FLOAT NOT NULL,
          x FLOAT NOT NULL, y FLOAT NOT NULL, z FLOAT NOT NULL, rotation FLOAT NOT NULL);
        CREATE TABLE wines (id INTEGER PRIMARY KEY, producer VARCHAR(160) NOT NULL,
          name VARCHAR(200) NOT NULL, appellation VARCHAR(160) NOT NULL,
          region VARCHAR(120) NOT NULL, country VARCHAR(80) NOT NULL, vintage INTEGER,
          colour VARCHAR(16) NOT NULL, style VARCHAR(24) NOT NULL, grapes JSON NOT NULL,
          price FLOAT, drink_from INTEGER NOT NULL, peak_from INTEGER NOT NULL,
          peak_to INTEGER NOT NULL, drink_to INTEGER NOT NULL,
          window_source VARCHAR(16) NOT NULL, notes TEXT NOT NULL, created_at DATETIME NOT NULL);
        CREATE TABLE bottles (id INTEGER PRIMARY KEY,
          wine_id INTEGER NOT NULL REFERENCES wines (id) ON DELETE CASCADE,
          rack_id INTEGER REFERENCES racks (id), "row" INTEGER, col INTEGER,
          added_at DATETIME NOT NULL, opened_at DATETIME, rating INTEGER,
          tasting_note TEXT NOT NULL);
        CREATE UNIQUE INDEX one_bottle_per_slot ON bottles (rack_id, "row", col)
          WHERE opened_at IS NULL AND rack_id IS NOT NULL;
        CREATE TABLE photos (id INTEGER PRIMARY KEY,
          wine_id INTEGER REFERENCES wines (id) ON DELETE CASCADE,
          bottle_id INTEGER REFERENCES bottles (id) ON DELETE CASCADE,
          filename VARCHAR(64) NOT NULL, created_at DATETIME NOT NULL);
        INSERT INTO racks VALUES (1, 'Old', 2, 2, 0, 100, 100, 50, 0, 0, 0, 0);
        INSERT INTO wines VALUES (1, '', 'Bandol', 'Bandol', '', '', 2018, 'red', 'red_full',
          '[]', 20, 2024, 2027, 2036, 2043, 'appellation', '', '2026-12-29 12:00:00');
        INSERT INTO bottles VALUES (7, 1, 1, 0, 1, '2026-12-29 12:00:00', NULL, NULL, 'hi');
        INSERT INTO photos VALUES (3, NULL, 7, 'a.jpg', '2026-12-29 12:00:00');
    """)
    db.close()
    for _ in range(2):  # Starting again must not upgrade twice.
        client = make_client()
        cellar = client.get("/api/cellar").json()
        assert cellar["racks"][0]["material"] == "wood"
        (bottle,) = cellar["bottles"]
        assert (bottle["id"], bottle["tasting_note"], bottle["photo_ids"]) == (7, "hi", [3])
    # From the version with rooms but no scans.
    db = sqlite3.connect(tmp_path / "cellar.db")
    db.executescript("""
        ALTER TABLE rooms DROP COLUMN scan_file;
        ALTER TABLE rooms DROP COLUMN scanned_at;
        ALTER TABLE rooms DROP COLUMN decor;
        ALTER TABLE racks DROP COLUMN place;
        ALTER TABLE photos DROP COLUMN quad;
        ALTER TABLE photos DROP COLUMN label_file;
        CREATE TABLE before (id INTEGER PRIMARY KEY, wine_id INTEGER REFERENCES wines (id),
          rack_id INTEGER, "row" INTEGER, col INTEGER, added_at DATETIME NOT NULL,
          opened_at DATETIME, rating INTEGER, tasting_note TEXT NOT NULL,
          look JSON NOT NULL, flipped BOOLEAN NOT NULL);
        INSERT INTO before SELECT id, wine_id, rack_id, "row", col, added_at, opened_at, rating,
          tasting_note, look, flipped FROM bottles;
        DROP TABLE bottles;
        ALTER TABLE before RENAME TO bottles;
        CREATE UNIQUE INDEX one_bottle_per_slot ON bottles (rack_id, "row", col)
          WHERE opened_at IS NULL AND rack_id IS NOT NULL;
        ALTER TABLE wines DROP COLUMN not_same;
        ALTER TABLE wines DROP COLUMN town;
        ALTER TABLE wines DROP COLUMN value_low;
        ALTER TABLE wines DROP COLUMN value_high;
        ALTER TABLE wines DROP COLUMN value_at;
        ALTER TABLE wines DROP COLUMN value_sources;
        PRAGMA user_version = 1;
    """)
    db.close()
    client = make_client()
    room = client.put("/api/room", json={"width": 1, "depth": 2, "height": 2}).json()
    assert room["scan"] is None
    slot = {"rack_id": 1, "row": 0, "col": 1}
    assert client.post("/api/bottles/unidentified", json={"slots": [slot]}).status_code == 409


def test_a_second_cellar_with_known_wines(client, real, tmp_path):
    wine = {"name": "Pauillac", "appellation": "Pauillac", "colour": "red", "vintage": 2009}
    plan = {
        "legend": {"A": {"glass": "#10160f", "flipped": True, "wine": wine}, "b": {}},
        "racks": [{"name": "Shelf 1", "place": "Fridge", "material": "cabinet", "map": ["AbA"]}],
    }
    assert load(client, plan, tmp_path) == 3
    cellar = client.get("/api/cellar").json()
    rack = next(r for r in cellar["racks"] if r["place"] == "Fridge")
    inside = [b for b in cellar["bottles"] if b["rack_id"] == rack["id"]]
    assert len({b["wine_id"] for b in inside if b["flipped"]}) == 1
    assert [b["wine_id"] for b in inside].count(None) == 1
    assert {r["place"] for r in cellar["racks"] if r is not rack} == {""}
