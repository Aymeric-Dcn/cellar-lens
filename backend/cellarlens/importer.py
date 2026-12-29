"""Load a whole cellar from a drawing: python -m cellarlens.importer my-cellar.json

Each rack is drawn as text, one character per place, seen from the front:

    "map": ["KK..R",
            "KK  ."]

A space is a niche, a dot an empty slot, and a letter a bottle whose look is
given in "legend". The labels are read later, in the app.
"""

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
        send("PUT", "/room", json={k: room[k] for k in ("width", "depth", "height")})
        for surface, name in room.get("surfaces", {}).items():
            picture = (folder / name).read_bytes()
            send("PUT", f"/room/{surface}", files={"file": (name, picture, "image/jpeg")})

    added = 0
    for drawn in plan["racks"]:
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
            flipped = look.pop("flipped", False)
            body = {"slots": places, "look": look, "flipped": flipped}
            send("POST", "/bottles/unidentified", json=body)
            added += len(places)
    # Last, so that the bottles above count as already visible in the scan.
    if scan := plan.get("room", {}).get("scan"):
        send("PUT", "/room/scan", files={"file": (scan, (folder / scan).read_bytes())})
    return added


def main() -> None:
    from .main import create_app

    if len(sys.argv) != 2:
        sys.exit(__doc__)
    file = Path(sys.argv[1])
    settings = get_settings().model_copy(update={"cellar_password": ""})
    client = TestClient(create_app(settings))
    cellar = client.get("/api/cellar").json()
    if cellar["racks"] or cellar["bottles"]:
        sys.exit("This cellar is not empty, nothing was changed.")
    added = load(client, json.loads(file.read_text("utf-8")), file.parent)
    print(f"Added {added} bottles to identify.")


if __name__ == "__main__":
    main()
