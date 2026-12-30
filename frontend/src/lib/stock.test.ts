import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Wine } from "../types";
import { lastDrunk, levelOf, stockOf } from "./stock";

const bottle = (wine_id: number | null, opened_at: string | null = null, empty = false) => ({ wine_id, opened_at, empty }) as Bottle;

describe("levelOf", () => {
  it("warns when a group is nearly finished, not when it was always small", () => {
    expect(levelOf(1, 5)).toBe("last");
    expect(levelOf(1, 0)).toBe("single");
    expect([levelOf(2, 1), levelOf(3, 3)]).toEqual(["low", "low"]);
    expect([levelOf(2, 0), levelOf(3, 2), levelOf(4, 20), levelOf(0, 6)]).toEqual([null, null, null, null]);
  });
});

it("leaves souvenirs and unidentified bottles out of the count", () => {
  const cellar = {
    wines: [{ id: 1 }, { id: 2 }] as Wine[],
    bottles: [bottle(1), bottle(1, "2026-12-01"), bottle(1, null, true), bottle(1, "2026-12-02", true), bottle(2, null, true), bottle(null)],
  } as Cellar;
  const stock = stockOf(cellar);
  expect(stock.get(1)).toMatchObject({ left: 1, drunk: 1, level: "last" });
  expect(stock.get(2)).toMatchObject({ left: 0, drunk: 0, level: null });
  expect(lastDrunk(cellar.bottles, 1)).toBe("2026-12-01");
  expect(lastDrunk(cellar.bottles, 2)).toBeNull();
});
