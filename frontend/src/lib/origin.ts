/** Where a wine comes from, on the map. Worked out here from its appellation, then its region. */
import outlines from "../atlas/map.json";
import towns from "../atlas/places.json";
import type { Wine } from "../types";

export type Country = "france" | "italy";
export type LatLon = [number, number];

export interface Origin {
  country: Country;
  /** Key of an area drawn on the map. */
  area: string;
  /** Its appellation, or null when only the area is known. */
  place: string | null;
  at: LatLon;
  /** The estate when its town is known, else the same as `at`. */
  home: LatLon;
}
interface Outline {
  west: number;
  north: number;
  kx: number;
  ky: number;
  height: number;
  areas: Record<string, { path: string; at: number[]; box: number[] }>;
}

export const MAP = outlines as Record<Country, Outline>;

export const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\bst\b/g, "saint").replace(/[^a-z0-9]+/g, " ").trim();

interface Town {
  key: string;
  name: string;
  country: Country;
  area: string;
  at: LatLon;
}
// The longest name first: "Côtes du Rhône Villages" before "Côtes du Rhône".
const TOWNS: Town[] = Object.entries(towns as unknown as Record<Country, Record<string, Record<string, LatLon>>>)
  .flatMap(([country, areas]) =>
    Object.entries(areas).flatMap(([area, names]) =>
      Object.entries(names).map(([name, at]) => ({ key: plain(name), name, country: country as Country, area, at })),
    ),
  )
  .sort((a, b) => b.key.length - a.key.length);

/** Regions as people and the AI write them. */
const AREAS: [string, Country, string][] = [
  ["alsace", "france", "alsace"], ["beaujolais", "france", "beaujolais-bourgogne"],
  ["bourgogne", "france", "beaujolais-bourgogne"], ["burgundy", "france", "beaujolais-bourgogne"],
  ["bordeaux", "france", "bordeaux"], ["champagne", "france", "champagne"],
  ["corse", "france", "corse"], ["corsica", "france", "corse"], ["jura", "france", "jura"],
  ["languedoc", "france", "languedoc-roussillon"], ["roussillon", "france", "languedoc-roussillon"],
  ["loire", "france", "loire"], ["provence", "france", "provence"], ["rhone", "france", "rhone"],
  ["savoie", "france", "savoie"], ["savoy", "france", "savoie"], ["sud ouest", "france", "sud-ouest"],
  ["south west", "france", "sud-ouest"], ["southwest", "france", "sud-ouest"],
  ["piemont", "italy", "piemonte"], ["piedmont", "italy", "piemonte"], ["piemonte", "italy", "piemonte"],
  ["toscane", "italy", "toscana"], ["tuscany", "italy", "toscana"], ["toscana", "italy", "toscana"],
  ["venetie", "italy", "veneto"], ["veneto", "italy", "veneto"], ["sicile", "italy", "sicilia"],
  ["sicily", "italy", "sicilia"], ["sicilia", "italy", "sicilia"], ["pouilles", "italy", "puglia"],
  ["apulia", "italy", "puglia"], ["puglia", "italy", "puglia"], ["sardaigne", "italy", "sardegna"],
  ["sardinia", "italy", "sardegna"], ["campanie", "italy", "campania"], ["campania", "italy", "campania"],
  ["abruzzes", "italy", "abruzzo"], ["abruzzo", "italy", "abruzzo"], ["lombardie", "italy", "lombardia"],
  ["lombardy", "italy", "lombardia"], ["ombrie", "italy", "umbria"], ["umbria", "italy", "umbria"],
];

const holds = (text: string, key: string) => ` ${text} `.includes(` ${key} `);

export function originOf(wine: Pick<Wine, "appellation" | "name" | "region" | "country" | "town_places">): Origin | null {
  const from = place(wine);
  const towns = wine.town_places ?? [];
  if (from) {
    // A merchant may be far from the vines: the point stays in the area of the wine.
    const near = towns
      .filter((t) => t.country === from.country && t.area === from.area)
      .sort((a, b) => kilometres(a.at, from.at) - kilometres(b.at, from.at))[0];
    return { ...from, home: near?.at ?? from.at };
  }
  // "Vin de France" says nothing, but the town of the estate does.
  const [town] = towns;
  if (towns.length !== 1 || !MAP[town.country].areas[town.area]) return null;
  return { country: town.country, area: town.area, place: null, at: town.at, home: town.at };
}

function place(wine: Pick<Wine, "appellation" | "name" | "region" | "country">): Omit<Origin, "home"> | null {
  const country = plain(wine.country);
  const abroad = country && !["france", "italie", "italy", "italia"].includes(country);
  if (abroad) return null;
  // The name only counts when the appellation says nothing: "Château Margaux" is one thing, "La Côte" another.
  for (const text of [plain(wine.appellation), wine.appellation ? "" : plain(wine.name)]) {
    const town = text && TOWNS.find((t) => holds(text, t.key));
    if (town) return { country: town.country, area: town.area, place: town.name, at: town.at };
  }
  const region = plain(wine.region);
  const found = AREAS.find(([key]) => holds(region, key));
  if (!found) return null;
  return { country: found[1], area: found[2], place: null, at: MAP[found[1]].areas[found[2]].at as LatLon };
}

/** From latitude and longitude to the frame the outlines are drawn in. */
export function project(country: Country, [lat, lon]: LatLon) {
  const { west, north, kx, ky } = MAP[country];
  return { x: (lon - west) * kx, y: (north - lat) * ky };
}

export function kilometres([a, b]: LatLon, [c, d]: LatLon): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((c - a) * rad) / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(((d - b) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
