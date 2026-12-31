import { describe, expect, it } from "vitest";
import type { Bottle, Cellar } from "../types";
import { rack } from "./fixtures";
import { inPolygon, isUnknown, nextUnknown, similarNeighbours, toRead } from "./groups";

/** One letter per capsule colour, "x" for a bottle already identified. */
function draw(lines: string[], rack_id = 1, firstId = 0): Bottle[] {
  return lines.flatMap((line, row) =>
    [...line].flatMap((sign, col) =>
      sign === "."
        ? []
        : [{
            id: firstId + row * 10 + col, wine_id: sign === "x" ? 5 : null, rack_id, row, col,
            added_at: "", opened_at: null, rating: null, tasting_note: "", photo_ids: [],
            look: { capsule: sign }, flipped: false, empty: sign === "e",
          }],
    ),
  );
}
const ids = (bottles: Bottle[]) => bottles.map((b) => b.id).sort((a, b) => a - b);

describe("toRead", () => {
  it("gathers the bottles of each photo, which are no longer to identify", () => {
    const [a, b, c, d] = draw(["RRRR"]);
    const all = [{ ...a, reading_id: "one" }, { ...b, reading_id: "two" }, { ...c, reading_id: "one" }, d];
    expect(toRead(all).map((r) => [r.id, ids(r.bottles)])).toEqual([["one", [0, 2]], ["two", [1]]]);
    expect(ids(all.filter(isUnknown))).toEqual([3]);
    expect(ids(similarNeighbours(all, d))).toEqual([3]);
  });
});

describe("similarNeighbours", () => {
  const bottles = draw(["RR.K", ".RKK", "x..R"]);
  const at = (id: number) => bottles.find((b) => b.id === id)!;

  it("does not group bottles seen from behind, which all look alike", () => {
    const behind = draw(["RR"]).map((b) => ({ ...b, flipped: true, look: { glass: "#101010" } }));
    expect(similarNeighbours(behind, behind[0])).toHaveLength(1);
  });

  it("follows touching bottles of the same colour, diagonals included", () => {
    expect(ids(similarNeighbours(bottles, at(0)))).toEqual([0, 1, 11]);
    expect(ids(similarNeighbours(bottles, at(3)))).toEqual([3, 12, 13]);
  });

  it("leaves out bottles further away, turned around, identified or in another rack", () => {
    expect(ids(similarNeighbours(bottles, at(23)))).toEqual([23]);
    const others = [...bottles, ...draw(["RR"], 2, 100)];
    expect(ids(similarNeighbours(others, at(0)))).toEqual([0, 1, 11]);
    const turned = bottles.map((b) => (b.id === 1 ? { ...b, flipped: true } : b));
    expect(ids(similarNeighbours(turned, at(0)))).toEqual([0, 11]);
    const drunk = bottles.map((b) => (b.id === 1 ? { ...b, empty: true } : b));
    expect(ids(similarNeighbours(drunk, at(0)))).toEqual([0, 11]);
  });
});

describe("nextUnknown", () => {
  it("finishes the rack, then moves on to the next one, then says it is over", () => {
    const bottles = [...draw(["xe", "xR"]), ...draw(["K"], 2, 100)];
    const cellar = { year: 2026, racks: [rack, { ...rack, id: 2 }], wines: [], room: null, bottles } as Cellar;
    expect(nextUnknown(cellar, bottles[0])?.id).toBe(11);
    expect(nextUnknown(cellar, bottles[3])?.id).toBe(100);
    expect(nextUnknown({ ...cellar, bottles: draw(["xx"]) }, bottles[0])).toBeNull();
  });
});

it("finds what a hand-drawn triangle holds", () => {
  const triangle = [{ x: 5, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  expect(inPolygon({ x: 5, y: 5 }, triangle)).toBe(true);
  expect(inPolygon({ x: 1, y: 2 }, triangle)).toBe(false);
  expect(inPolygon({ x: 5, y: 11 }, triangle)).toBe(false);
  expect(inPolygon({ x: 5, y: 5 }, triangle.slice(0, 2))).toBe(false);
});
