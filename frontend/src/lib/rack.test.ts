import { describe, expect, it } from "vitest";
import { rack } from "./fixtures";
import { markerCorners, markerId, markerOwner, rackSize, slotAt, slotCentre } from "./rack";


describe("rack geometry", () => {
  it.each([false, true])("finds every slot back from its centre (staggered: %s)", (staggered) => {
    const r = { ...rack, staggered };
    for (let row = 0; row < r.rows; row++)
      for (let col = 0; col < r.cols; col++)
        expect(slotAt(r, slotCentre(r, row, col))).toEqual({ rack_id: 1, row, col });
  });

  it("knows what is outside", () => {
    expect(slotAt(rack, { x: -1, y: 10 })).toBeNull();
    expect(slotAt(rack, { x: 10, y: 271 })).toBeNull();
    // The half-slot notch at the start of a shifted row.
    expect(slotAt({ ...rack, staggered: true }, { x: 20, y: 100 })).toBeNull();
  });

  it("keeps markers beside the slots, never over them", () => {
    const { width, height } = rackSize(rack);
    for (let corner = 0; corner < 4; corner++) {
      for (const p of markerCorners(rack, corner)) {
        expect(p.x < 0 || p.x > width).toBe(true);
        expect(p.y >= 0 && p.y <= height).toBe(true);
      }
      expect(markerOwner(markerId(1, corner), [rack])).toEqual({ rack, corner });
    }
    expect(markerOwner(200, [rack])).toBeNull();
  });
});
