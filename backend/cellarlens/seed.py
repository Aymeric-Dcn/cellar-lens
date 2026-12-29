"""Fill an empty cellar with invented bottles: python -m cellarlens.seed"""

import sys

from fastapi.testclient import TestClient

from .config import Settings, get_settings

# The estates are invented, their towns are real.
# producer, appellation, colour, age in years, price, bottles, grapes, town
DEMO = [
    ("Domaine des Lauzes", "Bandol", "red", 9, 28, 6, "Mourvèdre, Grenache", "La Cadière-d'Azur"),
    ("Château Roquebelle", "Pauillac", "red", 14, 85, 5, "Cabernet Sauvignon, Merlot", "Pauillac"),
    ("Château Vertheuil-Lagrave", "Saint-Estèphe", "red", 18, 64, 3, "Cabernet Sauvignon, Merlot", "Saint-Estèphe"),
    ("Château Montbrisac", "Margaux", "red", 24, 110, 2, "Cabernet Sauvignon, Merlot", "Arsac"),
    ("Château Peyrelongue", "Saint-Émilion Grand Cru", "red", 11, 38, 6, "Merlot, Cabernet Franc", "Saint-Émilion"),
    ("Mas du Grand Cade", "Pic Saint-Loup", "red", 5, 16, 8, "Syrah, Grenache", "Claret"),
    ("Domaine Vauclair", "Gevrey-Chambertin", "red", 12, 62, 3, "Pinot Noir", "Gevrey-Chambertin"),
    ("Domaine Vauclair", "Beaune Premier Cru", "red", 8, 44, 4, "Pinot Noir", "Beaune"),
    ("Cave des Trois Ormes", "Côtes du Rhône", "red", 6, 9, 9, "Grenache, Syrah", "Visan"),
    ("Domaine Sarrasine", "Châteauneuf-du-Pape", "red", 21, 45, 3, "Grenache, Mourvèdre, Syrah", "Courthézon"),
    ("Domaine de la Combe Noire", "Côte-Rôtie", "red", 10, 72, 3, "Syrah", "Ampuis"),
    ("Clos Marnay", "Morgon", "red", 4, 14, 6, "Gamay", "Villié-Morgon"),
    ("Château Lacombade", "Cahors", "red", 8, 17, 5, "Malbec", "Puy-l'Évêque"),
    ("Clos des Perrières", "Chinon", "red", 6, 15, 4, "Cabernet Franc", "Cravant-les-Côteaux"),
    ("Tenuta Belriposo", "Barolo", "red", 13, 58, 3, "Nebbiolo", "Barolo"),
    ("Fattoria Monteluce", "Chianti Classico", "red", 6, 22, 5, "Sangiovese", "Gaiole in Chianti"),
    ("Domaine Vauclair", "Meursault", "white", 7, 55, 3, "Chardonnay", "Meursault"),
    ("Domaine de l'Estuaire", "Muscadet", "white", 3, 8, 7, "Melon de Bourgogne", "Vallet"),
    ("Domaine Bressande", "Chablis Premier Cru", "white", 6, 27, 5, "Chardonnay", "Chablis"),
    ("Maison Kerner", "Alsace Gewurztraminer", "white", 5, 15, 4, "Gewurztraminer", "Eguisheim"),
    ("Domaine Ostertal", "Alsace Riesling", "white", 9, 24, 5, "Riesling", "Andlau"),
    ("Domaine Haut-Revard", "Chignin-Bergeron", "white", 4, 13, 4, "Roussanne", "Chignin"),
    ("Fruitière du Plateau", "Château-Chalon", "white", 13, 48, 2, "Savagnin", "Voiteur"),
    ("Domaine des Lauzes", "Bandol", "rose", 2, 18, 4, "Mourvèdre, Cinsault", "La Cadière-d'Azur"),
    ("Bastide Clairvent", "Côtes de Provence", "rose", 3, 11, 5, "Grenache, Cinsault", "Cotignac"),
    ("Maison Aubertin", "Champagne", "sparkling", None, 34, 5, "Pinot Noir, Chardonnay", "Verzenay"),
    ("Champagne Delorme-Riquet", "Champagne", "sparkling", 11, 52, 3, "Chardonnay", "Cramant"),
    ("Château Miralande", "Sauternes", "sweet", 16, 42, 3, "Sémillon, Sauvignon Blanc", "Bommes"),
    ("Cellier des Terrasses", "Banyuls", "fortified", 8, 22, 2, "Grenache", "Banyuls-sur-Mer"),
]  # fmt: skip

WALL = {
    "rows": 9, "cols": 12, "material": "terracotta",
    "slot_w_mm": 100, "slot_h_mm": 100, "y": 0.35,
}  # fmt: skip
FRIDGE = {
    "rows": 1, "cols": 6, "material": "cabinet", "place": "Wine fridge",
    "slot_w_mm": 90, "slot_h_mm": 95,
}  # fmt: skip
RACKS = [
    WALL | {"name": "Left wall", "x": -0.68, "z": 0.75, "rotation": 90},
    WALL | {"name": "Back wall"},
    WALL | {"name": "Right wall", "x": 0.68, "z": 0.75, "rotation": -90},
    FRIDGE | {"name": "Shelf 1", "y": 0.5},
    FRIDGE | {"name": "Shelf 2", "y": 0.35},
    FRIDGE | {"name": "Shelf 3", "y": 0.2},
]
# Ready to drink cold.
CHILLED = ("white", "rose", "sparkling")


def _runs(rack: dict, width: int):
    """Slots a few at a time, from the bottom, with gaps: a full cellar never lasts."""
    for row in reversed(range(rack["rows"])):
        for start in range(0, rack["cols"], width):
            yield [
                {"rack_id": rack["id"], "row": row, "col": col}
                for col in range(start, min(start + width, rack["cols"]))
            ]


def seed(client: TestClient, year: int) -> int:
    decor = [
        {"kind": "demijohn", "x": 0.42, "z": 0.35, "height": 0.42},
        {"kind": "wicker", "x": -0.42, "z": 0.3, "height": 0.36},
    ]
    room = {"width": 1.4, "depth": 2.2, "height": 1.8, "decor": decor}
    client.put("/api/room", json=room).raise_for_status()
    racks = [client.post("/api/racks", json=body).raise_for_status().json() for body in RACKS]
    walls = [_runs(rack, 4) for rack in racks[:3]]
    fridge = [slot for rack in racks[3:] for run in _runs(rack, 6) for slot in run]
    # The bottom rows of a wall go first, then the bottles climb.
    added = 0
    for i, wine in enumerate(DEMO):
        producer, appellation, colour, age, price, count, grapes, town = wine
        body = {
            "producer": producer,
            "name": appellation,
            "appellation": appellation,
            "country": "Italie" if producer.startswith(("Tenuta", "Fattoria")) else "France",
            "colour": colour,
            "vintage": None if age is None else year - age,
            "price": price,
            "grapes": grapes.split(", "),
            "town": town,
        }
        saved = client.post("/api/wines", json=body).raise_for_status().json()
        places = []
        if colour in CHILLED and fridge:
            places.append(fridge.pop(0))
        while len(places) < count:
            places += next(walls[i % 3])
        client.post(
            "/api/bottles", json={"wine_id": saved["id"], "slots": places[:count]}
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
