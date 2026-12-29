import pytest
from cellarlens.ai.base import Find

PAGE = {"url": "https://example.com/wine", "title": "Shop"}


def find(producer, name, appellation="Bandol", **extra):
    fields = {
        "kind": "close", "region": "Provence", "country": "France", "colour": "red",
        "low": 20, "high": 25, "why_fr": "Même cépage.", "why_en": "Same grape.", "page": 1,
    }  # fmt: skip
    return Find(producer=producer, name=name, appellation=appellation, **{**fields, **extra}), PAGE


def test_found_wines_are_kept_for_next_time(client, ai, add):
    wine, _ = add(producer="Domaine Tempier", grapes=["Mourvèdre"], price=40)
    url = f"/api/wines/{wine['id']}/discover"
    assert client.get(url).json() is None
    ai.finds = [find("Château de Pibarnon", "Bandol")]
    answer = client.post(url)
    assert answer.status_code == 200
    assert answer.json()["finds"][0]["producer"] == "Château de Pibarnon"
    assert answer.json()["finds"][0]["source"] == PAGE
    assert client.get(url).json() == answer.json()
    assert "Mourvèdre" in ai.asked[1] and "40 euros" in ai.asked[1]
    assert ai.owned == ["Domaine Tempier Bandol"]


@pytest.mark.parametrize(
    ("producer", "name", "kept"),
    [
        ("Domaine Tempier", "Bandol", False),
        ("DOMAINE TEMPIER", "", False),
        ("Domaine Tempier", "La Tourtine", True),
        ("Château Pradeaux", "Bandol", True),
    ],
)
def test_what_we_own_is_left_out(client, ai, add, producer, name, kept):
    wine, _ = add(producer="Domaine Tempier")
    ai.finds = [find(producer, name)]
    assert client.post(f"/api/wines/{wine['id']}/discover").status_code == (200 if kept else 404)


def test_impossible_prices_and_repeats_are_dropped(client, ai, add):
    wine, _ = add()
    ai.finds = [find("A", "Un", low=90, high=10), find("A", "Un"), find("B", "Deux", low=None)]
    finds = client.post(f"/api/wines/{wine['id']}/discover").json()["finds"]
    assert [(f["producer"], f["low"], f["high"]) for f in finds] == [
        ("A", None, None),
        ("B", None, None),
    ]


def test_a_failed_search_keeps_the_last_answer(client, ai, add):
    wine, _ = add()
    url = f"/api/wines/{wine['id']}/discover"
    ai.finds = [find("Château Pradeaux", "Bandol")]
    client.post(url)
    ai.finds = []
    assert client.post(url).status_code == 404
    ai.broken = True
    assert client.post(url).status_code == 502
    assert client.get(url).json()["finds"]
    assert client.delete(f"/api/wines/{wine['id']}").status_code < 300
    assert client.get(url).status_code == 404


def test_needs_a_model_that_searches(make_client):
    client = make_client()
    body = {"name": "Bandol", "colour": "red"}
    wine = client.post("/api/wines", json=body).json()
    assert client.post(f"/api/wines/{wine['id']}/discover").status_code == 503
