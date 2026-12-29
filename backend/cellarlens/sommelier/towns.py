"""Where a town is, from the name printed on a label."""

import gzip
import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import TypedDict

from .text import normalise

FILE = Path(__file__).parent / "data/towns.tsv.gz"
# "33210 Fargues", "Fargues (33)", "San Pietro in Cariano (VR)"
POSTCODE = re.compile(r"\b(\d{2})\d{3}\b")
SUFFIX = re.compile(r"\((\w{2})\)")
# The list has "Castellet" where labels say "Le Castellet".
ARTICLE = re.compile(r"^(le|la|les|l) (?=\w)")
MOST = 12


class Place(TypedDict):
    at: tuple[float, float]
    country: str
    area: str


def _key(name: str) -> str:
    return ARTICLE.sub("", normalise(name))


@lru_cache(1)
def _towns() -> dict[str, list[tuple[str, Place]]]:
    towns = defaultdict(list)
    for line in gzip.decompress(FILE.read_bytes()).decode().splitlines():
        name, district, lat, lon, country, area = line.split("\t")
        place = Place(at=(float(lat), float(lon)), country=country, area=area)
        towns[_key(name)].append((district, place))
    return dict(towns)


@lru_cache(512)
def find_town(text: str) -> tuple[Place, ...]:
    """Every town of that name: the map keeps the one that fits the wine."""
    if not text.strip():
        return ()
    district = (SUFFIX.search(text) or POSTCODE.search(text) or [None, None])[1]
    found = _towns().get(_key(POSTCODE.sub("", SUFFIX.sub("", text))), [])
    same = [place for where, place in found if district and where == district.upper()]
    return tuple((same or [place for _, place in found])[:MOST])
