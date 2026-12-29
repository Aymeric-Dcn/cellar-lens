"""One wine entered twice, and checking entries against their photos."""


def entered_twice(client, add, rack, jpeg):
    one = {"producer": "Briancourt", "vintage": None}
    a, _ = add("Brut Rosé", "sparkling", [(0, 0)], rack["id"], **one)
    b, _ = add("Champagne rosé", "rose", [(0, 1)], rack["id"], **one, price=18, notes="Gift")
    for wine in (a, b):
        files = {"file": ("a.jpg", jpeg)}
        client.post("/api/photos", files=files, data={"wine_id": wine["id"]})
    return a["id"], b["id"]


def test_merging_keeps_every_bottle_and_photo(client, add, rack, jpeg):
    a, b = entered_twice(client, add, rack, jpeg)
    client.post(f"/api/wines/{b}/value")
    kept = client.post(f"/api/wines/{a}/merge", json={"other_id": b}).json()
    assert (kept["name"], kept["colour"], kept["price"]) == ("Brut Rosé", "sparkling", 18)
    assert (kept["notes"], kept["worth"], len(kept["photo_ids"])) == ("Gift", 100, 2)
    cellar = client.get("/api/cellar").json()
    assert [w["id"] for w in cellar["wines"]] == [a]
    assert [x["wine_id"] for x in cellar["bottles"]] == [a, a]
    for photo in kept["photo_ids"]:
        assert client.get(f"/api/photos/{photo}").status_code == 200
    assert client.post(f"/api/wines/{a}/merge", json={"other_id": a}).status_code == 422
    assert client.post(f"/api/wines/{a}/merge", json={"other_id": b}).status_code == 404


def test_look_alikes_can_be_told_apart(client, add, rack, jpeg):
    a, b = entered_twice(client, add, rack, jpeg)
    client.post(f"/api/wines/{a}/different", json={"other_id": b})
    wines = client.get("/api/cellar").json()["wines"]
    assert [w["not_same"] for w in wines] == [[b], [a]]


def test_ai_compares_both_photos(client, ai, add, rack, jpeg):
    a, b = entered_twice(client, add, rack, jpeg)
    answer = client.post(f"/api/wines/{a}/compare", json={"other_id": b}).json()
    assert answer == {"same": True, "reason": "Même étiquette"}
    assert ai.compared[0] == 2 and "Champagne rosé" in ai.compared[2]
    bare, _ = add("Bandol")
    url = f"/api/wines/{bare['id']}"
    assert client.post(f"{url}/compare", json={"other_id": a}).status_code == 409
    assert client.post(f"{url}/reread").status_code == 409


def test_reading_again_changes_nothing(client, ai, add, rack, jpeg):
    a, _ = entered_twice(client, add, rack, jpeg)
    assert client.post(f"/api/wines/{a}/reread").json()["wine"]["vintage"] == 2019
    assert client.get("/api/cellar").json()["wines"][0]["vintage"] is None


def test_rose_champagne_is_always_filed_under_bubbles(client, ai, jpeg):
    ai.label = ai.label.model_copy(update={"appellation": "Champagne", "colour": "rose"})
    read = client.post("/api/labels/read", files={"files": ("a.jpg", jpeg)}).json()
    assert read["wine"]["colour"] == "sparkling"
