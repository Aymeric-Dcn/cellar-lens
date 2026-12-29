import { describe, expect, it } from "vitest";
import { layoutCallouts } from "./callouts";

const frame = { top: 50, bottom: 650, gap: 60 };

describe("layoutCallouts", () => {
  it("spreads tags of neighbouring bottles", () => {
    const targets = [1, 2, 3, 4, 5, 6].map((id) => ({ id, anchor: { x: id * 10, y: 640 } }));
    const tags = layoutCallouts(targets, frame);
    for (const side of ["left", "right"]) {
      const ys = tags.filter((t) => t.side === side).map((t) => t.y);
      expect(ys).toHaveLength(3);
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(60);
      expect(Math.max(...ys)).toBeLessThanOrEqual(650);
    }
  });

  it("leaves a lone tag level with its bottle", () => {
    expect(layoutCallouts([{ id: 1, anchor: { x: 5, y: 300 } }], frame)[0].y).toBe(300);
  });
});
