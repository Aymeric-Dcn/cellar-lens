import { describe, expect, it } from "vitest";
import type { Bottle } from "../types";
import { drunkOnce } from "./drunk";

const bottle = (id: number, more: Partial<Bottle> = {}) =>
  ({ id, wine_id: 1, rack_id: 1, row: 0, col: 0, opened_at: "2026-12-29", empty: false, ...more }) as Bottle;

describe("drunkOnce", () => {
  it("does not count the souvenir of a bottle a second time", () => {
    expect(drunkOnce([bottle(1), bottle(2, { empty: true })]).map((b) => b.id)).toEqual([1]);
  });

  it("keeps old empties whose drinking was never recorded, and ignores what is still inside", () => {
    const all = [bottle(1, { empty: true }), bottle(2, { opened_at: null }), bottle(3, { col: 4 })];
    expect(drunkOnce(all).map((b) => b.id)).toEqual([1, 3]);
  });
});
