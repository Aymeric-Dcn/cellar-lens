"""Looking up a whole cellar without keeping the phone connected."""

import threading


def wait(client):
    client.app.state.completion.thread.join(5)
    return client.get("/api/completion").json()


def cellar_of(add, rack, count=3):
    return [
        add(f"Wine {i}", slots=[(0, i)], rack_id=rack["id"], vintage=2000 + i)[0]["id"]
        for i in range(count)
    ]


def test_fills_every_wine_and_cuts_labels(client, ai, add, rack, jpeg):
    first, *_ = cellar_of(add, rack)
    add("Drunk long ago")
    client.post("/api/photos", files={"file": ("a.jpg", jpeg)}, data={"wine_id": first})
    assert client.post("/api/completion").status_code == 202
    end = wait(client)
    assert (end["running"], end["done"], end["total"], end["not_found"]) == (False, 3, 3, [])
    wines = client.get("/api/cellar").json()["wines"]
    assert [w["worth"] for w in wines] == [100, 100, 100, None]
    assert wines[0]["label"]
    client.post("/api/completion")
    assert wait(client)["total"] == 0


def test_reports_wines_without_a_price(client, ai, add, rack):
    wines = cellar_of(add, rack, 2)
    ai.found = None
    client.post("/api/completion")
    assert wait(client)["not_found"] == wines


def test_gives_up_when_nothing_answers(client, ai, add, rack):
    cellar_of(add, rack, 4)
    ai.broken = True
    client.post("/api/completion")
    end = wait(client)
    assert end["failed"] and end["done"] == 2


def test_can_be_stopped_and_never_runs_twice(client, ai, add, rack):
    cellar_of(add, rack, 3)
    started, go = threading.Event(), threading.Event()
    answer = ai.value

    def slow(wine):
        started.set()
        go.wait(5)
        return answer(wine)

    ai.value = slow
    client.post("/api/completion")
    started.wait(5)
    assert client.post("/api/completion").json()["running"]
    client.delete("/api/completion")
    go.set()
    end = wait(client)
    assert end["done"] == 1 and not end["running"]


def test_needs_a_model_that_searches(make_client):
    assert make_client().post("/api/completion").status_code == 503
