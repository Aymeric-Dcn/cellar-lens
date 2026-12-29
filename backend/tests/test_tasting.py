def test_each_wine_is_described_once_per_language(client, ai, add):
    wine, _ = add(producer="Domaine Tempier", grapes=["Mourvèdre"])
    url = f"/api/wines/{wine['id']}/tasting"
    assert client.get(url, params={"lang": "fr"}).json() is None
    note = client.post(url, params={"lang": "fr"}).json()
    assert note["summary"] == "French"
    assert (note["serve_low"], note["serve_high"]) == (4, 18)
    assert client.post(url, params={"lang": "fr"}).json() == note
    assert client.get(url, params={"lang": "fr"}).json() == note
    assert client.post(url, params={"lang": "en"}).json()["summary"] == "English"
    assert len(ai.tastings) == 2
    asked = ai.tastings[0]
    assert "Domaine Tempier" in asked[0] and "Mourvèdre" in asked[1]
    assert asked[2] == (wine["peak_from"], wine["peak_to"])


def test_a_corrected_wine_is_described_again(client, ai, add):
    wine, _ = add()
    url = f"/api/wines/{wine['id']}/tasting"
    client.post(url, params={"lang": "fr"})
    body = {"name": "Bandol", "appellation": "Bandol", "colour": "red", "vintage": 2018}
    client.put(f"/api/wines/{wine['id']}", json={**body, "price": 30, "notes": "From Paul"})
    assert client.get(url, params={"lang": "fr"}).json()
    client.put(f"/api/wines/{wine['id']}", json={**body, "vintage": 2010})
    assert client.get(url, params={"lang": "fr"}).json() is None


def test_failures_and_unknown_languages(client, ai, add, make_client):
    wine, _ = add()
    url = f"/api/wines/{wine['id']}/tasting"
    ai.broken = True
    assert client.post(url, params={"lang": "fr"}).status_code == 502
    assert client.get(url, params={"lang": "fr"}).json() is None
    assert client.post(url, params={"lang": "de"}).status_code == 422
    assert make_client().post(url, params={"lang": "fr"}).status_code == 503
