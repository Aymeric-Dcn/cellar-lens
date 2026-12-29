"""Empty bottles, and what the full ones are worth."""

import json

import httpx2
from cellarlens.ai.base import Value
from cellarlens.importer import load
from test_ai import claude


def test_empty_bottles_are_never_suggested(client, add, rack):
    _, (a, b) = add("Bandol", slots=[(0, 0), (0, 1)], rack_id=rack["id"])
    body = {"bottle_ids": [a["id"]], "empty": True}
    assert client.post("/api/bottles/empty", json=body).json()[0]["empty"] is True
    (found,) = client.post("/api/recommend", json={"dish": "lamb"}).json()["suggestions"]
    assert found["bottle_ids"] == [b["id"]]
    body["empty"] = False
    client.post("/api/bottles/empty", json=body)
    (found,) = client.post("/api/recommend", json={"dish": "lamb"}).json()["suggestions"]
    assert len(found["bottle_ids"]) == 2


def test_empty_bottles_can_be_imported_and_still_get_a_label(client, add, tmp_path):
    plan = {"legend": {"e": {"empty": True}}, "racks": [{"name": "Niche", "map": ["e"]}]}
    load(client, plan, tmp_path)
    (bottle,) = client.get("/api/cellar").json()["bottles"]
    wine, _ = add()
    slot = {k: bottle[k] for k in ("rack_id", "row", "col")}
    (named,) = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [slot]}).json()
    assert named["empty"] is True and named["wine_id"] == wine["id"]


def test_value_is_kept_until_the_wine_changes(client, ai, add):
    wine, _ = add("Pauillac", producer="Château X", price=20)
    url = f"/api/wines/{wine['id']}"
    valued = client.post(f"{url}/value").json()
    assert ai.asked == "Château X, Pauillac, 2018 (red)"
    assert (valued["value_low"], valued["worth"], valued["price"]) == (80, 100, 20)
    body = {"producer": "Château X", "name": "Pauillac", "appellation": "Pauillac"}
    body |= {"colour": "red", "vintage": 2018, "price": 25}
    assert client.put(url, json=body).json()["worth"] == 100
    assert client.put(url, json={**body, "vintage": 2019}).json()["worth"] == 25


def test_blanks_are_filled_even_without_a_price(client, ai, add):
    wine, _ = add("Pauillac", region="Médoc")
    ai.found = Value(None, None, [], ["Merlot"], "Bordeaux", "France")
    assert client.post(f"/api/wines/{wine['id']}/value").status_code == 404
    (kept,) = client.get("/api/cellar").json()["wines"]
    assert (kept["grapes"], kept["region"], kept["country"]) == (["Merlot"], "Médoc", "France")
    assert kept["value_low"] is None


def test_a_bargain_that_became_precious_is_held_back(client, add, rack):
    wine, _ = add("Pauillac", vintage=2010, price=15, slots=[(0, 0)], rack_id=rack["id"])
    client.post(f"/api/wines/{wine['id']}/value")
    answer = client.post("/api/recommend", json={"dish": "lamb"}).json()
    assert answer["suggestions"] == []
    assert answer["held_back"][0]["wine_id"] == wine["id"]


def test_no_price_is_better_than_a_made_up_one(client, ai, add, make_client):
    wine, _ = add()
    ai.found = None
    assert client.post(f"/api/wines/{wine['id']}/value").status_code == 404
    ai.broken = True
    assert client.post(f"/api/wines/{wine['id']}/value").status_code == 502
    assert make_client().post(f"/api/wines/{wine['id']}/value").status_code == 503


def test_claude_searches_resumes_and_cites():
    calls = []

    def text(value, citations=None):
        return {"type": "text", "text": value, "citations": citations}

    def page(url):
        return {
            "type": "web_search_result_location",
            "url": url,
            "title": "Shop",
            "encrypted_index": "x",
            "cited_text": "90",
        }

    reading = {"found": True, "low": 85, "high": 95}
    reading |= {
        "grapes": ["Mourvèdre"],
        "region": "Provence",
        "country": "France",
        "town": "Bandol",
    }
    answers = [
        ("pause_turn", [text("Looking. ")]),
        ("end_turn", [text("90 euros", [page("https://shop.fr/a"), page("http://plain.fr")])]),
        ("end_turn", [text(json.dumps(reading))]),
    ]

    def handler(request):
        calls.append(json.loads(request.content))
        stop, content = answers[len(calls) - 1]
        body = {"id": "m", "type": "message", "role": "assistant", "model": "m"}
        body |= {"content": content, "stop_reason": stop, "stop_sequence": None}
        return httpx2.Response(200, json=body | {"usage": {"input_tokens": 1, "output_tokens": 1}})

    value = claude(handler).value("Bandol, 2018")
    assert (value.low, value.high, value.grapes) == (85, 95, ["Mourvèdre"])
    assert value.sources == [{"url": "https://shop.fr/a", "title": "Shop"}]
    assert calls[0]["tools"][0]["max_uses"] == 3
    assert calls[1]["messages"][-1]["role"] == "assistant"
    assert "90 euros" in calls[2]["messages"][0]["content"][0]["text"]


def test_claude_only_suggests_wines_a_page_speaks_of():
    calls = []
    page = {"type": "web_search_result_location", "title": "Shop", "encrypted_index": "x"}
    page |= {"url": "https://shop.fr/pibarnon", "cited_text": "Pibarnon"}
    wine = {"kind": "close", "producer": "Pibarnon", "name": "Bandol", "appellation": "Bandol"}
    wine |= {"region": "Provence", "country": "France", "colour": "red", "low": 30, "high": 35}
    wine |= {"why_fr": "Même cépage.", "why_en": "Same grape."}
    finds = {"wines": [wine | {"page": 1}, wine | {"page": 0}, wine | {"page": 7}]}
    answers = [("Pibarnon, 30 euros", [page]), (json.dumps(finds), None)]

    def handler(request):
        calls.append(json.loads(request.content))
        text, citations = answers[len(calls) - 1]
        content = [{"type": "text", "text": text, "citations": citations}]
        body = {"id": "m", "type": "message", "role": "assistant", "model": "m"}
        body |= {"content": content, "stop_reason": "end_turn", "stop_sequence": None}
        return httpx2.Response(200, json=body | {"usage": {"input_tokens": 1, "output_tokens": 1}})

    found = claude(handler).discover("Bandol, 2018", "", ["Domaine Tempier"])
    assert [source["url"] for _, source in found] == ["https://shop.fr/pibarnon"]
    assert "Domaine Tempier" in calls[0]["messages"][0]["content"]
    assert "Pibarnon, 30 euros [page 1]" in calls[1]["messages"][0]["content"][0]["text"]
