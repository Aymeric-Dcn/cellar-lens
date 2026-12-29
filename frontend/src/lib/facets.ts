/** Every way to sort the cellar. The map and the statistics both filter and count with these. */
import type { Cellar, Rack, Wine } from "../types";
import { drunkOnce } from "./drunk";
import { grapesOf } from "./grapes";
import { originOf, plain } from "./origin";

export const FACETS = [
  "area", "appellation", "grape", "producer", "colour", "vintage", "decade", "price", "status", "until", "country", "stock", "place", "rack",
] as const;
export type Facet = (typeof FACETS)[number];
export type Filters = Partial<Record<Facet, string>>;
export const MEASURES = ["bottles", "wines", "value", "average"] as const;
export type Measure = (typeof MEASURES)[number];
export type Pool = "inside" | "drunk" | "empty";

/** Bottles of one wine in one rack. */
export interface Row {
  wine: Wine;
  rack: Rack | null;
  bottles: number;
  /** Bottles of this wine in all racks. */
  held: number;
}
export interface Group {
  key: string;
  rows: Row[];
}

export const UNKNOWN = "?";
/** Lower ends. The last band has no upper end. */
export const PRICES = [0, 10, 20, 50, 100, 300];
/** Years from now, and bottles of one wine. */
export const YEARS_LEFT = [0, 1, 3, 6, 11];
export const HELD = [1, 2, 4, 7];
const STATUSES = ["past", "drink_soon", "peak", "ready", "too_young"];
/** These read in their own order: a year after the year before. */
const ORDERED: Facet[] = ["vintage", "decade", "price", "status", "until", "stock"];

const COUNTRIES: Record<string, string> = { france: "france", italie: "italy", italy: "italy", italia: "italy" };

const band = (limits: number[], n: number) => String(limits.findLastIndex((low) => n >= low));

export function rowsOf(cellar: Cellar, pool: Pool): Row[] {
  const racks = new Map(cellar.racks.map((r) => [r.id, r]));
  const wines = new Map(cellar.wines.map((w) => [w.id, w]));
  const bottles = pool === "drunk" ? drunkOnce(cellar.bottles) : cellar.bottles.filter((b) => !b.opened_at && b.empty === (pool === "empty"));
  const held = new Map<number, number>();
  const rows = new Map<string, Row>();
  for (const b of bottles) {
    const wine = b.wine_id === null ? undefined : wines.get(b.wine_id);
    if (!wine) continue;
    held.set(wine.id, (held.get(wine.id) ?? 0) + 1);
    const key = `${wine.id}:${b.rack_id}`;
    const row = rows.get(key) ?? { wine, rack: racks.get(b.rack_id ?? -1) ?? null, bottles: 0, held: 0 };
    row.bottles += 1;
    rows.set(key, row);
  }
  for (const row of rows.values()) row.held = held.get(row.wine.id)!;
  return [...rows.values()];
}

/** A blend has several grapes, so a row can belong to several groups. */
export function keysOf({ wine, rack, held }: Row, facet: Facet, year: number): string[] {
  const one = (value: string | number | null | undefined) => [value === null || value === undefined || value === "" ? UNKNOWN : String(value)];
  switch (facet) {
    case "area": return one(originOf(wine)?.area ?? wine.region);
    case "appellation": return one(originOf(wine)?.place ?? wine.appellation);
    case "grape": return wine.grapes.length ? grapesOf(wine) : [UNKNOWN];
    case "producer": return one(wine.producer);
    case "colour": return one(wine.colour);
    case "vintage": return one(wine.vintage);
    case "decade": return one(wine.vintage && Math.floor(wine.vintage / 10) * 10);
    case "price": return one(wine.worth === null ? null : band(PRICES, wine.worth));
    case "status": return one(wine.status);
    case "until": return one(band(YEARS_LEFT, wine.drink_to - year));
    case "country": return one(originOf(wine)?.country ?? COUNTRIES[plain(wine.country)] ?? wine.country);
    case "stock": return one(band(HELD, held));
    case "place": return [rack ? rack.place : UNKNOWN];
    case "rack": return one(rack?.id);
  }
}

/** Rows that pass every filter, except those on the facets left out. */
export function sift(rows: Row[], filters: Filters, year: number, ...except: Facet[]): Row[] {
  const active = (Object.entries(filters) as [Facet, string | undefined][]).filter(([f, key]) => key !== undefined && !except.includes(f));
  return rows.filter((row) => active.every(([facet, key]) => keysOf(row, facet, year).includes(key!)));
}

export function measure(rows: Row[], what: Measure): number {
  if (what === "wines") return new Set(rows.map((r) => r.wine.id)).size;
  if (what === "bottles") return rows.reduce((sum, r) => sum + r.bottles, 0);
  const priced = rows.filter((r) => r.wine.worth !== null);
  const value = priced.reduce((sum, r) => sum + r.wine.worth! * r.bottles, 0);
  return what === "value" ? value : value / (measure(priced, "bottles") || 1);
}

function inOrder(facet: Facet, a: string, b: string): number {
  if (facet === "status") return STATUSES.indexOf(a) - STATUSES.indexOf(b);
  return Number(a) - Number(b);
}

export type Order = "most" | "least" | "natural";

/** One group per value of the facet. What is unknown always comes last. */
export function groupBy(rows: Row[], facet: Facet, year: number, what: Measure, order: Order, label: (key: string) => string): Group[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) for (const key of keysOf(row, facet, year)) groups.set(key, [...(groups.get(key) ?? []), row]);
  const natural = (a: Group, b: Group) => (ORDERED.includes(facet) ? inOrder(facet, a.key, b.key) : label(a.key).localeCompare(label(b.key)));
  const sizes = new Map([...groups].map(([key, list]) => [key, measure(list, what)]));
  const bySize = (a: Group, b: Group) => sizes.get(b.key)! - sizes.get(a.key)!;
  return [...groups]
    .map(([key, list]) => ({ key, rows: list }))
    .sort((a, b) =>
      Number(a.key === UNKNOWN) - Number(b.key === UNKNOWN) || (order === "natural" ? 0 : order === "most" ? bySize(a, b) : bySize(b, a)) || natural(a, b));
}

/** The wines of these rows once each, with their bottles. */
export function winesOf(rows: Row[]): { wine: Wine; bottles: number }[] {
  const found = new Map<number, { wine: Wine; bottles: number }>();
  for (const { wine, bottles } of rows) found.set(wine.id, { wine, bottles: (found.get(wine.id)?.bottles ?? 0) + bottles });
  return [...found.values()];
}

/** What to look at after choosing a value: from a grape to its appellations, and back. */
const AFTER: Partial<Record<Facet, Facet[]>> = {
  area: ["appellation", "grape", "producer"],
  appellation: ["grape", "producer", "vintage"],
  grape: ["appellation", "producer", "colour"],
  producer: ["grape", "appellation", "vintage"],
};
export function nextFacet(chosen: Facet, filters: Filters): Facet {
  const after = AFTER[chosen] ?? ["appellation", "grape", "producer", "vintage"];
  return after.find((f) => filters[f] === undefined) ?? "vintage";
}
