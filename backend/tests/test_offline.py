"""Changes made without a signal, and sent later."""

from datetime import datetime

KEY = {"X-Once": "3f1c"}


def bottles(client):
    return client.get("/api/cellar").json()["bottles"]


def test_a_change_sent_twice_is_made_once(client, add):
    wine, _ = add("Bandol")
    before = len(bottles(client))
    body = {"wine_id": wine["id"], "slots": [], "unplaced": 2}
    assert client.post("/api/bottles", json=body, headers=KEY).status_code == 201
    assert client.post("/api/bottles", json=body, headers=KEY).status_code == 208
    assert len(bottles(client)) == before + 2


def test_a_change_that_failed_can_be_tried_again(client, add, rack):
    _, (a,) = add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    wine, _ = add("Chablis")
    slot = {"rack_id": rack["id"], "row": 0, "col": 0}
    body = {"wine_id": wine["id"], "slots": [slot]}
    assert client.post("/api/bottles", json=body, headers=KEY).status_code == 409
    client.post(f"/api/bottles/{a['id']}/move", json={"slot": None})
    assert client.post("/api/bottles", json=body, headers=KEY).status_code == 201


def test_a_photo_sent_twice_is_kept_once(client, rack, jpeg, tmp_path):
    for status in (201, 208):
        files = [("files", ("a.jpg", jpeg))]
        sent = client.post("/api/readings", files=files, data={"unplaced": 1}, headers=KEY)
        assert sent.status_code == status
    assert len(bottles(client)) == 1
    assert len(list((tmp_path / "photos").glob("*.jpg"))) == 1


def test_a_bottle_opened_earlier_keeps_its_date(client, add, rack):
    _, (a, b) = add("Bandol", slots=[(0, 0), (0, 1)], rack_id=rack["id"])
    client.post(f"/api/bottles/{a['id']}/open", json={"at": "2024-12-31T23:30:00+01:00"})
    client.post(f"/api/bottles/{b['id']}/open", json={"at": "2999-01-01T00:00:00Z"})
    opened = {x["id"]: x["opened_at"] for x in bottles(client)}
    assert opened[a["id"]].startswith("2024-12-31T22:30")
    assert datetime.fromisoformat(opened[b["id"]]).year < 2999
