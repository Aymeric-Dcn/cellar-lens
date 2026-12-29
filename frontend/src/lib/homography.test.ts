import { describe, expect, it } from "vitest";
import { apply, findHomography, invert } from "./homography";

const truth = [0.8, 0.1, 120, -0.05, 0.9, 60, 0.0002, 0.0004, 1];
const grid = [0, 300, 600].flatMap((x) => [0, 250, 500].map((y) => ({ x, y })));

describe("findHomography", () => {
  it("recovers a perspective from four corners", () => {
    const corners = [grid[0], grid[2], grid[6], grid[8]];
    const h = findHomography(corners.map((from) => ({ from, to: apply(truth, from) })))!;
    for (const p of grid) {
      const expected = apply(truth, p);
      expect(apply(h, p).x).toBeCloseTo(expected.x, 4);
      expect(apply(h, p).y).toBeCloseTo(expected.y, 4);
    }
  });

  it("averages out noise when there are more points", () => {
    const pairs = grid.map((from, i) => {
      const to = apply(truth, from);
      return { from, to: { x: to.x + (i % 2 ? 1 : -1), y: to.y + (i % 3 ? 0.5 : -1) } };
    });
    const h = findHomography(pairs)!;
    const centre = apply(truth, { x: 300, y: 250 });
    const found = apply(h, { x: 300, y: 250 });
    expect(Math.hypot(found.x - centre.x, found.y - centre.y)).toBeLessThan(1);
  });

  it("gives up on too few or aligned points", () => {
    const line = [0, 1, 2, 3].map((i) => ({ from: { x: i, y: i }, to: { x: i, y: i } }));
    expect(findHomography(line)).toBeNull();
    expect(findHomography(line.slice(0, 3))).toBeNull();
  });

  it("inverts", () => {
    const p = apply(invert(truth)!, apply(truth, { x: 42, y: 7 }));
    expect(p.x).toBeCloseTo(42);
    expect(p.y).toBeCloseTo(7);
  });
});
