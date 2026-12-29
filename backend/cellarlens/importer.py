"""Load a whole cellar from a drawing: python -m cellarlens.importer my-cellar.json

Each rack is drawn as text, one character per place, seen from the front:

    "map": ["KK..R",
            "KK  ."]

A space is a niche, a dot an empty slot, and a letter a bottle whose look is
given in "legend". The labels are read later, in the app, unless the entry says
what it is: "wine": {"name": ..., "colour": ...}.

With --add, racks whose name is new are added to a cellar already in use, and
everything else in it is left alone. A file named - is read from standard input,
which works in Docker without copying it in first:

    docker compose exec -T app python -m cellarlens.importer --add - < my-cellar.json
"""

import base64
import json
import sys
from collections import defaultdict
from pathlib import Path

from fastapi.testclient import TestClient

from .config import get_settings


def load(client: TestClient, plan: dict, folder: Path) -> int:
    """Returns the number of bottles added."""

    def send(method: str, path: str, **body):
        answer = client.request(method, f"/api{path}", **body)
        if answer.is_error:
            raise SystemExit(f"{path}: {answer.text}")
        return answer.json()

    if room := plan.get("room"):
        size = {k: room[k] for k in ("width", "depth", "height")}
        send("PUT", "/room", json={**size, "decor": room.get("decor", [])})
        for surface, name in room.get("surfaces", {}).items():
            picture = (folder / name).read_bytes()
            send("PUT", f"/room/{surface}", files={"file": (name, picture, "image/jpeg")})

    added = 0
    known = {rack["name"] for rack in send("GET", "/cellar")["racks"]}
    for drawn in plan.get("racks", []):
        if drawn["name"] in known:
            continue
        rows = drawn["map"]
        cols = max(map(len, rows))
        rows = [line.ljust(cols) for line in rows]
        body = {k: v for k, v in drawn.items() if k != "map"} | {
            "rows": len(rows),
            "cols": cols,
            "missing": [
                [r, c] for r, line in enumerate(rows) for c in range(cols) if line[c] == " "
            ],
        }
        rack = send("POST", "/racks", json=body)
        slots = defaultdict(list)
        for r, line in enumerate(rows):
            for c, sign in enumerate(line):
                if sign not in " .":
                    slots[sign].append({"rack_id": rack["id"], "row": r, "col": c})
        for sign, places in slots.items():
            look = dict(plan["legend"][sign])
            wine = look.pop("wine", None)
            flags = {k: look.pop(k, False) for k in ("flipped", "empty")}
            body = {"slots": places, "look": look, **flags}
            send("POST", "/bottles/unidentified", json=body)
            if wine:
                wine_id = send("POST", "/wines", json=wine)["id"]
                send("POST", "/bottles", json={"wine_id": wine_id, "slots": places})
            added += len(places)
    if labels := plan.get("labels"):
        stick_labels(client, labels)
    if values := plan.get("values"):
        set_values(client, values)
    if towns := plan.get("towns"):
        print(f"Placed {len(send('POST', '/wines/towns', json={'towns': towns}))} wines.")
    # Last, so that the bottles above count as already visible in the scan.
    if scan := plan.get("room", {}).get("scan"):
        send("PUT", "/room/scan", files={"file": (scan, (folder / scan).read_bytes())})
    return added


def _key(wine: dict) -> tuple:
    return tuple(wine.get(k) for k in ("producer", "name", "vintage"))


def set_values(client: TestClient, values: list[dict]) -> None:
    """Fill in what the search did not find. A value already there is kept."""
    waiting = {
        _key(w): w["id"]
        for w in client.get("/api/cellar").json()["wines"]
        if w["value_low"] is None
    }
    done = 0
    for value in values:
        if (wine_id := waiting.pop(_key(value), None)) is None:
            continue
        body = {k: value[k] for k in ("low", "high", "sources") if k in value}
        answer = client.put(f"/api/wines/{wine_id}/value", json=body)
        if answer.is_error:
            raise SystemExit(answer.text)
        done += 1
    print(f"Added {done} prices.")


def stick_labels(client: TestClient, labels: list[dict]) -> None:
    """Give wines without a photo theirs. The picture is base64, so one file holds everything."""

    waiting = {
        _key(w): w["id"] for w in client.get("/api/cellar").json()["wines"] if not w["photo_ids"]
    }
    stuck = 0
    for label in labels:
        wine_id = waiting.pop(_key(label), None)
        if wine_id is None:
            continue
        picture = base64.b64decode(label["image"])
        data = {"wine_id": wine_id, "quad": json.dumps(label["quad"])}
        answer = client.post("/api/photos", files={"file": ("l.jpg", picture)}, data=data)
        if answer.is_error:
            raise SystemExit(answer.text)
        stuck += 1
    print(f"Added {stuck} labels.")


def main() -> None:
    from .main import create_app

    args = sys.argv[1:]
    adding = "--add" in args
    files = [a for a in args if a != "--add"]
    if len(files) != 1:
        sys.exit(__doc__)
    if files[0] == "-":
        text, folder = sys.stdin.read(), Path()
    else:
        text, folder = Path(files[0]).read_text("utf-8"), Path(files[0]).parent
    settings = get_settings().model_copy(update={"cellar_password": ""})
    client = TestClient(create_app(settings))
    cellar = client.get("/api/cellar").json()
    if not adding and (cellar["racks"] or cellar["bottles"]):
        sys.exit("This cellar is not empty, nothing was changed. Use --add to add new racks.")
    added = load(client, json.loads(text), folder)
    print(f"Added {added} bottles.")


if __name__ == "__main__":
    main()
