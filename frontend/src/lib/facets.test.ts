import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Rack, Wine } from "../types";
import { type Facet, FACETS, groupBy, keysOf, measure, nextFacet, rowsOf, sift, UNKNOWN, winesOf } from "./facets";

const YEAR = 2026;
const wine = (id: number, extra: Partial<Wine>) =>
  ({ id, producer: "", name: `W${id}`, appellation: "", region: "", country: "", vintage: null, colour: "red", grapes: [], worth: null, status: "ready", drink_to: 2030, ...extra }) as Wine;
const bottle = (id: number, wine_id: number | null, rack_id: number | null, extra: Partial<Bottle> = {}) =>
  ({ id, wine_id, rack_id, opened_at: null, empty: false, ...extra }) as Bottle;
const cellar = {
  year: YEAR,
  racks: [{ id: 1, name: "Left", place: "" }, { id: 2, name: "Shelf", place: "Fridge" }] as Rack[],
  wines: [
    wine(1, { producer: "Sabon", appellation: "Châteauneuf-du-Pape", grapes: ["Grenache", "Shiraz"], vintage: 2019, worth: 60, status: "peak" }),
    wine(2, { producer: "Ferbras", appellation: "Côte-Rôtie", grapes: ["Syrah"], vintage: 2024, worth: 30, status: "too_young", drink_to: 2040 }),
    wine(3, { appellation: "Pauillac", grapes: ["Merlot"], vintage: 1998, status: "past", drink_to: 2020 }),
  ],
  bottles: [
    bottle(1, 1, 1), bottle(2, 1, 1), bottle(3, 1, 2), bottle(4, 2, 1), bottle(5, 3, null), bottle(6, null, 1),
    bottle(7, 3, 1, { empty: true }), bottle(8, 2, null, { opened_at: "2026-01-01" }),
  ],
} as unknown as Cellar;
const rows = rowsOf(cellar, "inside");
const keys = (facet: Facet, list = rows, order: "most" | "natural" = "most") => groupBy(list, facet, YEAR, "bottles", order, (k) => k).map((g) => g.key);

describe("rowsOf", () => {
  it("keeps full, drunk and empty bottles apart, and leaves out the unidentified", () => {
    expect(measure(rows, "bottles")).toBe(5);
    expect(measure(rowsOf(cellar, "empty"), "bottles")).toBe(1);
    expect(measure(rowsOf(cellar, "drunk"), "bottles")).toBe(1);
  });
  it("finds every facet of every row", () => {
    for (const row of rows) for (const facet of FACETS) expect(keysOf(row, facet, YEAR).length).toBeGreaterThan(0);
  });
});

describe("sift", () => {
  it("goes from a grape to its appellations, and from an appellation to its grapes", () => {
    expect(keys("appellation", sift(rows, { grape: "Syrah" }, YEAR))).toEqual(["Châteauneuf-du-Pape", "Côte-Rôtie"]);
    expect(keys("grape", sift(rows, { appellation: "Châteauneuf-du-Pape" }, YEAR))).toEqual(["Grenache", "Syrah"]);
  });
  it("combines filters, and can leave one out to offer the other choices", () => {
    expect(winesOf(sift(rows, { grape: "Syrah", vintage: "2024" }, YEAR)).map((w) => w.wine.id)).toEqual([2]);
    expect(keys("grape", sift(rows, { grape: "Merlot" }, YEAR, "grape"))).toHaveLength(3);
  });
  it("tells the main cellar, which has no name, from no filter", () => {
    expect(measure(sift(rows, { place: "" }, YEAR), "bottles")).toBe(3);
    expect(measure(sift(rows, { place: "Fridge" }, YEAR), "bottles")).toBe(1);
  });
});

describe("groupBy", () => {
  it("puts what follows a natural order in it, and the unknown last", () => {
    expect(keys("vintage", rows, "natural")).toEqual(["1998", "2019", "2024"]);
    expect(keys("status", rows, "natural")).toEqual(["past", "peak", "too_young"]);
    expect(keys("producer")).toEqual(["Sabon", "Ferbras", UNKNOWN]);
    expect(keys("price", rows, "natural")).toEqual(["2", "3", UNKNOWN]);
    expect(keys("until", rows, "natural")).toEqual(["-1", "2", "4"]);
  });
});

it("counts one country once, placed on the map or not, in either language", () => {
  const country = (extra: Partial<Wine>) => keysOf({ wine: wine(9, extra), rack: null, bottles: 1, held: 1 }, "country", YEAR);
  expect(country({ appellation: "Vin de France", country: "France" })).toEqual(country({ appellation: "Pauillac", country: "France" }));
  expect(country({ country: "Italie" })).toEqual(country({ country: "Italy" }));
  expect(country({ country: "Espagne" })).toEqual(["Espagne"]);
});

describe("measure", () => {
  it("counts bottles, wines and money, and averages over priced bottles only", () => {
    expect([measure(rows, "bottles"), measure(rows, "wines"), measure(rows, "value"), measure(rows, "average")]).toEqual([5, 3, 210, 52.5]);
    expect(measure([], "average")).toBe(0);
  });
});

it("adds up the bottles of a wine kept in two places", () => {
  expect(winesOf(rows).find((w) => w.wine.id === 1)!.bottles).toBe(3);
});

it("offers something new after each choice", () => {
  expect(nextFacet("grape", { grape: "Syrah" })).toBe("appellation");
  expect(nextFacet("appellation", { grape: "Syrah", appellation: "Cornas" })).toBe("producer");
});
