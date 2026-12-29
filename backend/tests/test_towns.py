import pytest
from cellarlens.sommelier.towns import find_town


@pytest.mark.parametrize(
    ("text", "area", "near"),
    [
        ("Bergheim", "alsace", (48.2, 7.36)),
        ("Le Castellet", "provence", (43.2, 5.78)),
        ("33210 Fargues", "bordeaux", (44.54, -0.29)),
        ("Aigues-Vives (11)", "languedoc-roussillon", (43.23, 2.52)),
        ("Voegtlinshoffen", "alsace", (48.02, 7.28)),
        ("AŸ-CHAMPAGNE", "champagne", (49.06, 4.0)),
        ("San Pietro in Cariano (VR)", "veneto", (45.52, 10.89)),
    ],
)
def test_finds_a_town_as_labels_write_it(text, area, near):
    place = next(p for p in find_town(text) if p["at"] == pytest.approx(near, abs=0.05))
    assert place["area"] == area


def test_namesakes_and_strangers():
    assert len({p["area"] for p in find_town("Saint-Aubin")}) > 1
    assert find_town("Atlantis") == find_town("  ") == ()


def test_a_label_places_its_wine(client, jpeg):
    files = {"files": ("l.jpg", jpeg, "image/jpeg")}
    draft = client.post("/api/labels/read", files=files).json()["wine"]
    assert draft["town"] == "83330 Le Castellet"
    wine = client.post("/api/wines", json=draft).json()
    assert [p["area"] for p in wine["town_places"]] == ["provence"]


def test_towns_can_be_given_later_and_are_never_lost(client, add):
    wine, _ = add(producer="Domaine Tempier")
    other, _ = add(producer="Domaine Tempier", town="Bandol")
    body = {"towns": {"DOMAINE TEMPIER": "Le Castellet", "Nobody": "Paris"}}
    assert client.post("/api/wines/towns", json=body).json() == [wine["id"]]
    towns = {w["id"]: w["town"] for w in client.get("/api/cellar").json()["wines"]}
    assert towns == {wine["id"]: "Le Castellet", other["id"]: "Bandol"}
    kept = client.put(f"/api/wines/{wine['id']}", json={"name": "Bandol", "colour": "red"}).json()
    assert kept["town"] == "Le Castellet"
