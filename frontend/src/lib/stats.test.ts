import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Wine } from "../types";
import { cellarStats } from "./stats";

const wine = (id: number, more: Partial<Wine>) =>
  ({ id, colour: "red", status: "peak", vintage: 2015, value_low: null, value_high: null, worth: null, ...more }) as Wine;
const bottle = (wine_id: number | null, more: Partial<Bottle> = {}) =>
  ({ id: 0, wine_id, opened_at: null, empty: false, ...more }) as Bottle;

describe("cellarStats", () => {
  const cellar = {
    wines: [
      wine(1, { value_low: 80, value_high: 120, worth: 100, vintage: 1999 }),
      wine(2, { worth: 20, status: "drink_soon", colour: "white", vintage: null }),
      wine(3, {}),
      wine(4, { worth: 900 }),
    ],
    bottles: [
      bottle(1), bottle(1), bottle(2), bottle(3), bottle(null),
      bottle(4, { empty: true }), bottle(4, { opened_at: "2026-01-01" }), bottle(null, { empty: true }),
    ],
  } as Cellar;
  const stats = cellarStats(cellar);

  it("adds up a range, using the price paid where no value was found", () => {
    expect([stats.low, stats.high]).toEqual([180, 260]);
    expect([stats.priced, stats.unpriced]).toEqual([3, 1]);
  });

  it("leaves out empty and opened bottles, however fine", () => {
    expect(stats.finest.map((w) => w.id)).toEqual([1, 2]);
    expect([stats.bottles, stats.unknown, stats.empty]).toEqual([5, 1, 2]);
  });

  it("finds the oldest, the urgent ones and those still to value", () => {
    expect(stats.oldest[0].id).toBe(1);
    expect(stats.urgent).toEqual({ bottles: 1, worth: 20 });
    expect(stats.toComplete.map((w) => w.id)).toEqual([2, 3]);
    expect(stats.colours).toEqual([{ colour: "red", bottles: 3 }, { colour: "white", bottles: 1 }]);
  });
});
