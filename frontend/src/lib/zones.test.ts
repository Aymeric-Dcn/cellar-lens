import { describe, expect, it } from "vitest";
import type { Rack } from "../types";
import { neighbours, zonesOf } from "./zones";

const rack = (id: number, x: number, y: number, z: number, rotation: number, rows = 16, cols = 10): Rack => ({
  id, name: `R${id}`, x, y, z, rotation, rows, cols, staggered: false, slot_w_mm: 100, slot_h_mm: 100,
  marker_mm: 50, material: "terracotta", place: "", missing: [], marker_slots: null,
});
const room = [
  rack(1, 0, 0, 0, 0),
  rack(2, 0.63, 0, 0.67, -90),
  rack(3, -0.63, 0, 0.67, 90),
  rack(4, -0.63, 0, 1.28, 90, 20, 2),
  rack(5, -0.6, 1.2, 0.8, 91, 1, 2),
  rack(6, -0.58, 1.9, 0.67, 90, 1, 9),
];

describe("zonesOf", () => {
  it("gathers what is on the same stretch of wall, from top to bottom", () => {
    const left = zonesOf(room).find((z) => z.main.id === 3)!;
    expect(left.others.map((r) => r.id)).toEqual([6, 5]);
  });
  it("walks round the room from the left of the entrance", () => {
    expect(zonesOf(room).map((z) => z.main.id)).toEqual([4, 3, 1, 2]);
  });
  it("keeps racks side by side apart, from left to right", () => {
    expect(zonesOf([rack(1, 1.2, 0, 0, 0), rack(2, 0, 0, 0, 0)]).map((z) => z.main.id)).toEqual([2, 1]);
  });
  it("copes with an empty cellar", () => expect(zonesOf([])).toEqual([]));
});

describe("neighbours", () => {
  it("goes to the next wall, also from a niche, and round again", () => {
    const zones = zonesOf(room);
    expect(neighbours(zones, 5)!.map((r) => r.id)).toEqual([4, 1]);
    expect(neighbours(zones, 2)!.map((r) => r.id)).toEqual([1, 4]);
  });
  it("goes from shelf to shelf in a fridge", () => {
    const zones = zonesOf([rack(1, 0, 0.6, 0, 0, 1, 6), rack(2, 0, 0.4, 0, 0, 1, 8), rack(3, 0, 0.2, 0, 0, 1, 6)]);
    expect(zones).toHaveLength(1);
    expect(neighbours(zones, 2)!.map((r) => r.id)).toEqual([1, 3]);
  });
  it("has nowhere to go with one rack", () => expect(neighbours(zonesOf([room[0]]), 1)).toBeNull());
});
