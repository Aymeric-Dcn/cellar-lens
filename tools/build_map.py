"""Draw the wine map: départements and Italian regions, merged into wine areas.

Run once, when the areas change: python tools/build_map.py departements.geojson regions.geojson
Sources: IGN Admin Express, Licence Ouverte (github.com/gregoiredavid/france-geojson),
and ISTAT, CC BY 4.0 (github.com/openpolis/geojson-italy).
Needs shapely.
"""

import json
import math
import sys
import unicodedata
from pathlib import Path

from shapely.geometry import box, shape
from shapely.ops import unary_union

OUT = Path(__file__).parents[1] / "frontend/src/atlas/map.json"
AREAS = {
    "alsace": "67 68",
    "beaujolais-bourgogne": "21 71 89 69N",
    "bordeaux": "33",
    "champagne": "51 10 02",
    "corse": "2A 2B",
    "jura": "39",
    "languedoc-roussillon": "34 11 66 30W",
    "loire": "44 49 37 41 18 58",
    "provence": "83 13 06 04",
    "rhone": "26 84 07 69S 30E 38W 42E",
    "savoie": "73 74",
    "sud-ouest": "24 47 46 82 81 32 65 64 40 31 12",
}
# These départements belong to two vineyards: (latitude or longitude, limit).
SPLITS = {
    "69": ("lat", 45.72, "N", "S"),
    "30": ("lon", 4.42, "E", "W"),
    "38": ("lon", 5.1, "E", "W"),
    "42": ("lon", 4.5, "E", "W"),
}


def slug(name: str) -> str:
    plain = unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode().lower()
    return "-".join("".join(c if c.isalnum() else " " for c in plain.split("/")[0]).split())


def pieces(features):
    out = {}
    for feature in features:
        code, land = feature["properties"]["code"], shape(feature["geometry"]).buffer(0)
        if code not in SPLITS:
            out[code] = land
            continue
        axis, limit, above, below = SPLITS[code]
        high = box(-20, limit, 40, 90) if axis == "lat" else box(limit, 0, 40, 90)
        out[code + above], out[code + below] = land & high, land - high
    return out


def draw(shapes, latitude, tolerance, smallest):
    """Paths in a frame 1000 wide. The same numbers place a town given by latitude and longitude."""
    squeeze = math.cos(math.radians(latitude))
    west, south, east, north = unary_union(list(shapes.values())).bounds
    scale = 1000 / ((east - west) * squeeze)
    frame = {"west": west, "north": north, "kx": scale * squeeze, "ky": scale}

    def path(land):
        parts = getattr(land, "geoms", [land])
        kept = [p for p in parts if p.area > smallest] or [max(parts, key=lambda p: p.area)]
        rings = []
        for part in kept:
            points = [
                f"{round((x - west) * frame['kx'])} {round((north - y) * frame['ky'])}"
                for x, y in part.exterior.coords
            ]
            rings.append("M" + "L".join(dict.fromkeys(points)) + "Z")
        return "".join(rings)

    areas = {}
    for key, land in shapes.items():
        simple = land.simplify(tolerance)
        centre = max(getattr(land, "geoms", [land]), key=lambda p: p.area).representative_point()
        middle = [round(centre.y, 2), round(centre.x, 2)]
        edges = [round(v, 3) for v in land.bounds]
        areas[key] = {
            "path": path(simple),
            "at": middle,
            "box": edges,
        }
    numbers = {k: round(v, 5) for k, v in frame.items()}
    return {**numbers, "height": round((north - south) * scale), "areas": areas}


def main(departments, regions):
    parts = pieces(json.loads(Path(departments).read_text("utf-8"))["features"])
    france = {
        key: unary_union([parts[c].buffer(0.004) for c in codes.split()])
        for key, codes in AREAS.items()
    }
    france["land"] = unary_union([p.buffer(0.004) for p in parts.values()])
    italy = {
        slug(f["properties"]["reg_name"]): shape(f["geometry"]).buffer(0.002)
        for f in json.loads(Path(regions).read_text("utf-8"))["features"]
    }
    italy["land"] = unary_union(list(italy.values()))
    result = {"france": draw(france, 46.5, 0.02, 0.004), "italy": draw(italy, 42, 0.03, 0.006)}
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(result, separators=(",", ":")), "utf-8")
    print({k: list(v["areas"]) for k, v in result.items()}, OUT.stat().st_size)


if __name__ == "__main__":
    main(*sys.argv[1:])
