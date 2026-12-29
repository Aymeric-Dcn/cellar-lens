"""List the towns of the wine areas, so that an estate can be placed by the town on its label.

Run once: python tools/build_towns.py communes.geojson municipalities.geojson
Same sources and licences as build_map.py. Needs shapely.
"""

import gzip
import json
import sys
from pathlib import Path

from build_map import AREAS, SPLITS, slug
from shapely.geometry import shape

OUT = Path(__file__).parents[1] / "backend/cellarlens/sommelier/data/towns.tsv.gz"
AREA_OF = {code: key for key, codes in AREAS.items() for code in codes.split()}


def read(path):
    for feature in json.loads(Path(path).read_text("utf-8"))["features"]:
        if land := feature["geometry"]:
            yield feature["properties"], shape(land).buffer(0).representative_point()


def french_area(code, point):
    if code in SPLITS:
        axis, limit, above, below = SPLITS[code]
        code += above if (point.y if axis == "lat" else point.x) >= limit else below
    return AREA_OF.get(code)


def main(communes, municipalities):
    rows = []
    for town, point in read(communes):
        code = town["code"][:2]
        if area := french_area(code, point):
            rows.append((town["nom"], code, f"{point.y:.3f}", f"{point.x:.3f}", "france", area))
    for town, point in read(municipalities):
        area = slug(town["reg_name"])
        row = (town["name"], town["prov_acr"], f"{point.y:.3f}", f"{point.x:.3f}", "italy", area)
        rows.append(row)
    text = "\n".join("\t".join(row) for row in sorted(rows))
    # No date inside, so that the same input gives the same file.
    OUT.write_bytes(gzip.compress(text.encode(), 9, mtime=0))
    print(len(rows), OUT.stat().st_size)


if __name__ == "__main__":
    main(*sys.argv[1:])
