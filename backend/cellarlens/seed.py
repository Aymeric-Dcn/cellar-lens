"""Fill an empty cellar with invented bottles: python -m cellarlens.seed"""

import sys

from fastapi.testclient import TestClient

from .config import Settings, get_settings

# producer, appellation, colour, age in years, price, bottles
DEMO = [
    ("Domaine des Lauzes", "Bandol", "red", 9, 28, 3),
    ("Château Roquebelle", "Pauillac", "red", 14, 85, 2),
    ("Château Peyrelongue", "Saint-Émilion Grand Cru", "red", 11, 38, 3),
    ("Mas du Grand Cade", "Pic Saint-Loup", "red", 5, 16, 5),
    ("Domaine Vauclair", "Gevrey-Chambertin", "red", 12, 62, 2),
    ("Cave des Trois Ormes", "Côtes du Rhône", "red", 6, 9, 4),
    ("Domaine Sarrasine", "Châteauneuf-du-Pape", "red", 21, 45, 1),
    ("Clos Marnay", "Morgon", "red", 4, 14, 3),
    ("Château Lacombade", "Cahors", "red", 8, 17, 2),
    ("Domaine Vauclair", "Meursault", "white", 7, 55, 2),
    ("Domaine de l'Estuaire", "Muscadet", "white", 3, 8, 4),
    ("Domaine Bressande", "Chablis Premier Cru", "white", 6, 27, 3),
    ("Maison Kerner", "Alsace Gewurztraminer", "white", 5, 15, 2),
    ("Domaine Haut-Revard", "Chignin-Bergeron", "white", 4, 13, 2),
    ("Fruitière du Plateau", "Château-Chalon", "white", 13, 48, 1),
    ("Domaine des Lauzes", "Bandol", "rose", 2, 18, 3),
    ("Bastide Clairvent", "Côtes de Provence", "rose", 3, 11, 2),
    ("Maison Aubertin", "Champagne", "sparkling", None, 34, 3),
    ("Château Miralande", "Sauternes", "sweet", 16, 42, 2),
    ("Cellier des Terrasses", "Banyuls", "fortified", 8, 22, 1),
]


def seed(client: TestClient, year: int) -> int:
    racks = [
        {"name": "Left wall", "rows": 6, "cols": 6, "x": -0.42},
        {"name": "Right wall", "rows": 5, "cols": 6, "x": 0.42, "staggered": True},
    ]
    slots = []
    for body in racks:
        rack = client.post("/api/racks", json=body).raise_for_status().json()
        slots += [
            {"rack_id": rack["id"], "row": row, "col": col}
            for row in range(rack["rows"])
            for col in range(rack["cols"])
            # Leave a few holes: a full cellar never lasts.
            if (row * 7 + col * 3) % 11 != 4
        ]
    added = 0
    for producer, appellation, colour, age, price, count in DEMO:
        body = {
            "producer": producer,
            "name": appellation,
            "appellation": appellation,
            "colour": colour,
            "vintage": None if age is None else year - age,
            "price": price,
        }
        wine = client.post("/api/wines", json=body).raise_for_status().json()
        places, slots = slots[:count], slots[count:]
        client.post(
            "/api/bottles", json={"wine_id": wine["id"], "slots": places}
        ).raise_for_status()
        added += count
    return added


def main() -> None:
    from .main import create_app

    settings: Settings = get_settings().model_copy(update={"cellar_password": ""})
    client = TestClient(create_app(settings))
    cellar = client.get("/api/cellar").json()
    if cellar["racks"] or cellar["wines"]:
        sys.exit("This cellar is not empty, nothing was changed.")
    print(f"Added {seed(client, cellar['year'])} demo bottles.")


if __name__ == "__main__":
    main()
