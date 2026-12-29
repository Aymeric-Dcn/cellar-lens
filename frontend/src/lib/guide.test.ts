import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Recommendation, Wine } from "../types";
import { rack } from "./fixtures";
import { bestPicks, pageOf, type Pick, picksAt, splitPast, step } from "./guide";

const bottle = (id: number, wine_id: number, more: Partial<Bottle> = {}) =>
  ({ id, wine_id, rack_id: 1, row: 0, col: id, opened_at: null, empty: false, ...more }) as Bottle;
const wine = (id: number, more: Partial<Wine> = {}) => ({ id, status: "drink_soon", drink_to: 2030, ...more }) as Wine;
const cellar = {
  racks: [rack],
  wines: [wine(1), wine(2, { drink_to: 2027 }), wine(3, { status: "peak" })],
  bottles: [bottle(1, 1, { empty: true }), bottle(2, 1), bottle(3, 1), bottle(4, 2), bottle(5, 3, { rack_id: null })],
} as Cellar;

describe("guide", () => {
  it("takes one bottle of each wine, best first, and skips what has no place", () => {
    const suggestions = [
      { wine_id: 3, bottle_ids: [5], reasons: [] },
      { wine_id: 1, bottle_ids: [2, 3], reasons: ["classic_pairing", "drink_soon"] },
      { wine_id: 2, bottle_ids: [4], reasons: ["drink_soon"] },
    ];
    const picks = bestPicks(cellar, { suggestions } as unknown as Recommendation);
    expect(picks.map((p) => [p.bottle.id, p.pairing])).toEqual([[2, "classic_pairing"], [4, null]]);
  });

  it("starts with the wine that waits the least, and never shows an empty bottle", () => {
    expect(picksAt(cellar, "drink_soon").map((p) => p.bottle.id)).toEqual([4, 2]);
  });

  it("offers five at a time until there are none left, then starts again", () => {
    const all = Array.from({ length: 12 }, (_, i) => i) as unknown as Pick[];
    expect(pageOf(all, 0)).toEqual({ from: 0, shown: [0, 1, 2, 3, 4], more: 5 });
    expect(pageOf(all, 1)).toEqual({ from: 5, shown: [5, 6, 7, 8, 9], more: 2 });
    expect(pageOf(all, 2)).toEqual({ from: 10, shown: [10, 11], more: 0 });
    expect(pageOf(all, 3).from).toBe(0);
    expect(pageOf([], 0)).toEqual({ from: 0, shown: [], more: 0 });
  });

  it("keeps wines past their best apart, unless there is nothing else", () => {
    const [a, b] = [{ status: "peak" }, { status: "past" }] as Pick[];
    expect(splitPast([b, a])).toEqual({ fresh: [a], past: [b] });
    expect(splitPast([b])).toEqual({ fresh: [b], past: [] });
  });

  it("goes round with the arrows", () => {
    expect([step(null, 1, 3), step(null, -1, 3), step(2, 1, 3), step(0, -1, 3), step(null, 1, 0)]).toEqual([0, 2, 0, 2, null]);
  });
});
