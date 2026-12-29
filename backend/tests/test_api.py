import io

from PIL import Image


def test_wine_window_is_worked_out_then_overridable(client, add):
    wine, _ = add("Bandol", vintage=2018)
    assert (wine["drink_from"], wine["drink_to"]) == (2024, 2043)
    assert wine["window_source"] == "appellation"
    window = {"drink_from": 2020, "peak_from": 2021, "peak_to": 2022, "drink_to": 2023}
    body = {"name": "Bandol", "colour": "red", "vintage": 2018, "window": window}
    changed = client.put(f"/api/wines/{wine['id']}", json=body).json()
    assert changed["window_source"] == "manual"
    assert changed["status"] == "past"
    body["window"] = {**window, "drink_from": 2030}
    assert client.put(f"/api/wines/{wine['id']}", json=body).status_code == 422


def test_one_bottle_per_slot(client, add, rack):
    wine, _ = add(slots=[(0, 0)], rack_id=rack["id"])
    slot = {"rack_id": rack["id"], "row": 0, "col": 0}
    again = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [slot]})
    assert again.status_code == 409
    twice = {"rack_id": rack["id"], "row": 1, "col": 1}
    both = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [twice, twice]})
    assert both.status_code == 409
    assert len(client.get("/api/cellar").json()["bottles"]) == 1
    outside = {"rack_id": rack["id"], "row": 9, "col": 0}
    missing = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [outside]})
    assert missing.status_code == 422


def test_moving_onto_a_bottle_swaps_them(client, add, rack):
    _, (a, b) = add(slots=[(0, 0), (2, 3)], rack_id=rack["id"])
    slot = {"rack_id": rack["id"], "row": 2, "col": 3}
    moved = client.post(f"/api/bottles/{a['id']}/move", json={"slot": slot}).json()
    places = {m["id"]: (m["row"], m["col"]) for m in moved}
    assert places == {a["id"]: (2, 3), b["id"]: (0, 0)}
    out = client.post(f"/api/bottles/{a['id']}/move", json={"slot": None}).json()
    assert out[0]["rack_id"] is None


def test_opening_frees_the_slot_and_can_be_undone(client, add, rack):
    wine, (bottle,) = add(slots=[(0, 0)], rack_id=rack["id"])
    url = f"/api/bottles/{bottle['id']}"
    opened = client.post(f"{url}/open", json={"rating": 4, "tasting_note": "Lovely"}).json()
    assert opened["opened_at"] and opened["rating"] == 4
    assert client.post(f"{url}/restore").json()["opened_at"] is None

    client.post(f"{url}/open", json={})
    slot = {"rack_id": rack["id"], "row": 0, "col": 0}
    refill = client.post("/api/bottles", json={"wine_id": wine["id"], "slots": [slot]})
    assert refill.status_code == 201
    assert client.post(f"{url}/restore").status_code == 409


def test_shrinking_or_deleting_a_rack_never_loses_bottles(client, add, rack):
    add(slots=[(2, 3)], rack_id=rack["id"])
    url = f"/api/racks/{rack['id']}"
    assert client.put(url, json={"name": "Left", "rows": 2, "cols": 4}).status_code == 409
    assert client.delete(url).status_code == 204
    (bottle,) = client.get("/api/cellar").json()["bottles"]
    assert bottle["rack_id"] is None


def test_unchanged_cellar_answers_304(client, add):
    first = client.get("/api/cellar")
    headers = {"If-None-Match": first.headers["etag"]}
    assert client.get("/api/cellar", headers=headers).status_code == 304
    add()
    assert client.get("/api/cellar", headers=headers).status_code == 200


def test_photos_are_cleaned_served_and_deleted_with_their_wine(client, add, jpeg, tmp_path):
    wine, _ = add()
    files = {"file": ("label.jpg", jpeg, "image/jpeg")}
    photo = client.post("/api/photos", files=files, data={"wine_id": wine["id"]}).json()
    served = client.get(f"/api/photos/{photo['id']}")
    assert served.headers["content-type"] == "image/jpeg"
    assert not Image.open(io.BytesIO(served.content)).getexif()
    assert client.get("/api/cellar").json()["wines"][0]["photo_ids"] == [photo["id"]]
    client.delete(f"/api/wines/{wine['id']}")
    assert not list((tmp_path / "photos").iterdir())


def test_rejects_files_that_are_not_photos(client, add):
    wine, _ = add()
    files = {"file": ("x.jpg", b"<svg onload=alert(1)>", "image/jpeg")}
    answer = client.post("/api/photos", files=files, data={"wine_id": wine["id"]})
    assert answer.status_code == 415


def test_label_reading_returns_an_unsaved_draft(client, ai, jpeg):
    files = [("files", ("a.jpg", jpeg, "image/jpeg"))]
    draft = client.post("/api/labels/read", files=files).json()
    assert draft["wine"]["producer"] == "Domaine Tempier"
    assert draft["window"]["drink_from"] == 2025
    assert client.get("/api/cellar").json()["wines"] == []

    ai.label.vintage = 2999
    assert client.post("/api/labels/read", files=files).json()["wine"]["vintage"] is None
    ai.label.is_wine_label = False
    assert client.post("/api/labels/read", files=files).status_code == 422
    ai.broken = True
    assert client.post("/api/labels/read", files=files).status_code == 502


def test_label_reading_without_ai(make_client, jpeg):
    files = [("files", ("a.jpg", jpeg, "image/jpeg"))]
    assert make_client().post("/api/labels/read", files=files).status_code == 503


def test_recommend_lists_only_bottles_still_there(client, add, rack):
    _, (a, b) = add("Bandol", slots=[(0, 0), (0, 1)], rack_id=rack["id"], price=25)
    add("Muscadet", colour="white", slots=[(1, 0)], rack_id=rack["id"], price=9)
    client.post(f"/api/bottles/{a['id']}/open", json={})
    answer = client.post("/api/recommend", json={"dish": "gigot d'agneau"}).json()
    assert answer["dish_labels_fr"] == ["Agneau"]
    assert [s["bottle_ids"] for s in answer["suggestions"]] == [[b["id"]]]


def test_unlisted_dish_asks_the_ai_once(client, ai, add, rack):
    add("Bandol", slots=[(0, 0)], rack_id=rack["id"])
    for _ in range(2):
        answer = client.post("/api/recommend", json={"dish": "Haggis"}).json()
        assert answer["dish_source"] == "ai"
        assert answer["suggestions"][0]["pairing"] == 1.0
    assert ai.dish_calls == 1
    ai.broken = True
    failed = client.post("/api/recommend", json={"dish": "Surströmming"}).json()
    assert failed["dish_understood"] is False
    assert failed["suggestions"]


def test_csv_export_defuses_formulas(client, add, rack):
    add("=HYPERLINK(1)", slots=[(0, 0)], rack_id=rack["id"])
    text = client.get("/api/export.csv").text
    assert "'=HYPERLINK(1)" in text and "Left,1,1" in text


def test_password_protects_everything(make_client):
    client = make_client(cellar_password="grenache")
    assert client.get("/api/session").json()["signed_in"] is False
    for path in ("/api/cellar", "/api/photos/1", "/api/export.csv"):
        assert client.get(path).status_code == 401
    assert client.post("/api/session", json={"password": "syrah"}).status_code == 401
    assert client.post("/api/session", json={"password": "grenache"}).status_code == 204
    assert client.get("/api/cellar").status_code == 200
    client.cookies.clear()
    for forged in ("9999999999.abc", "garbage", "."):
        assert client.get("/api/cellar", cookies={"cellar_session": forged}).status_code == 401


def test_password_attempts_are_limited(make_client):
    client = make_client(cellar_password="grenache")
    codes = [client.post("/api/session", json={"password": "x"}).status_code for _ in range(12)]
    assert codes[0] == 401 and codes[-1] == 429


def test_demo_cellar_fits_its_racks(client):
    from cellarlens.seed import DEMO, seed

    assert seed(client, 2026) == sum(row[-1] for row in DEMO)
    assert client.post("/api/recommend", json={"dish": "raclette"}).json()["suggestions"]


def test_wines_entered_earlier_follow_a_better_ageing_table(client, add):
    from cellarlens.models import Wine
    from cellarlens.routers.wines import refresh_windows

    wine, _ = add("Alsace", vintage=2018, colour="white", grapes=["Gewurztraminer"])
    window = {"drink_from": 2020, "peak_from": 2021, "peak_to": 2022, "drink_to": 2023}
    mine, _ = add("Alsace", vintage=2018, colour="white", window=window)
    with client.app.state.sessions() as session:
        session.get(Wine, wine["id"]).drink_to = 2024
        session.commit()
        assert refresh_windows(session) == 1
        assert session.get(Wine, wine["id"]).drink_to == 2028
        assert session.get(Wine, mine["id"]).drink_to == 2023
        assert refresh_windows(session) == 0


def test_a_bottle_we_drank_can_stay_as_a_souvenir(client, add, rack):
    wine, [bottle] = add(slots=[(0, 0)], rack_id=rack["id"])

    def inside():
        everything = client.get("/api/cellar").json()["bottles"]
        return [(b["empty"], b["row"], b["wine_id"]) for b in everything if not b["opened_at"]]

    url = f"/api/bottles/{bottle['id']}"
    body = {"rating": 5, "tasting_note": "Great", "keep": True}
    for _ in range(2):
        assert client.post(f"{url}/open", json=body).status_code == 200
        assert inside() == [(True, 0, wine["id"])]
    # Undoing gives the full bottle its slot back, without the souvenir.
    assert client.post(f"{url}/restore").status_code == 200
    assert inside() == [(False, 0, wine["id"])]
    assert client.post(f"{url}/open", json={"rating": None, "tasting_note": ""}).is_success
    assert inside() == []


def test_an_empty_bottle_can_be_taken_out_and_brought_back(client, add, rack):
    _, [bottle] = add(slots=[(0, 0)], rack_id=rack["id"])
    client.post("/api/bottles/empty", json={"bottle_ids": [bottle["id"]], "empty": True})
    url = f"/api/bottles/{bottle['id']}"
    assert client.post(f"{url}/open", json={"rating": None, "tasting_note": ""}).is_success
    back = client.post(f"{url}/restore").json()
    assert (back["empty"], back["opened_at"], back["row"]) == (True, None, 0)
