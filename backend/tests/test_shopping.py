import pytest


@pytest.fixture
def listed(client):
    def names():
        return [w["name"] for w in client.get("/api/cellar").json()["wines"] if w["to_buy"]]

    return names


def test_a_bottle_drunk_goes_on_the_list_until_it_is_settled(client, add, rack, listed):
    wine, (a, b) = add("Bandol", slots=[(0, 0), (0, 1)], rack_id=rack["id"])
    assert listed() == []
    client.post(f"/api/bottles/{a['id']}/open", json={})
    assert listed() == ["Bandol"]
    off = client.put(f"/api/wines/{wine['id']}/shopping", json={"wanted": False})
    assert off.json()["to_buy"] is False
    client.post(f"/api/bottles/{b['id']}/open", json={"keep": True})
    assert listed() == ["Bandol"]


def test_undoing_an_opening_takes_it_off(client, add, rack, listed):
    _, (a,) = add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    client.post(f"/api/bottles/{a['id']}/open", json={})
    client.post(f"/api/bottles/{a['id']}/restore")
    assert listed() == []


def test_old_empties_are_not_to_buy(client, add, rack, listed):
    _, (a,) = add("Pauillac", slots=[(0, 0)], rack_id=rack["id"])
    client.post("/api/bottles/empty", json={"bottle_ids": [a["id"]], "empty": True})
    client.post(f"/api/bottles/{a['id']}/open", json={})
    assert listed() == []


def test_buying_it_again_settles_it(client, add, rack, listed):
    wine, (a,) = add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    client.post(f"/api/bottles/{a['id']}/open", json={})
    client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [], "unplaced": 3})
    assert listed() == []


def test_any_wine_can_be_asked_for_and_deleted(client, add, listed):
    wine, _ = add("Bandol")
    client.put(f"/api/wines/{wine['id']}/shopping", json={"wanted": True})
    assert listed() == ["Bandol"]
    assert client.delete(f"/api/wines/{wine['id']}").status_code == 204
    assert client.put(f"/api/wines/{wine['id']}/shopping", json={"wanted": True}).status_code == 404
