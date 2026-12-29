import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Recommendation, Wine } from "../types";
import { rack } from "./fixtures";
import { bestPicks, soonPicks, step } from "./guide";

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
    expect(soonPicks(cellar).map((p) => p.bottle.id)).toEqual([4, 2]);
  });

  it("goes round with the arrows", () => {
    expect([step(null, 1, 3), step(null, -1, 3), step(2, 1, 3), step(0, -1, 3), step(null, 1, 0)]).toEqual([0, 2, 0, 2, null]);
  });
});
