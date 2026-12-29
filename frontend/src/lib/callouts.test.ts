import { describe, expect, it } from "vitest";
import { type Box, layoutCallouts, nearestOn } from "./callouts";

const area = { x: 10, y: 120, width: 380, height: 500 };
const tag = { width: 160, height: 48 };
const target = (id: number, x: number, y: number) => ({ id, anchor: { x, y }, radius: 30 });
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("layoutCallouts", () => {
  const crowd = [target(1, 60, 260), target(2, 240, 270), target(3, 350, 350), target(4, 120, 470)];

  it("hides no ring and overlaps no other tag", () => {
    const tags = layoutCallouts(crowd, area, tag);
    expect(tags).toHaveLength(4);
    tags.forEach((a, i) => {
      for (const { anchor, radius } of crowd) {
        const p = nearestOn(a, anchor);
        expect(Math.hypot(p.x - anchor.x, p.y - anchor.y)).toBeGreaterThan(radius);
      }
      for (const b of tags.slice(i + 1)) expect(overlap(a, b)).toBe(false);
    });
  });

  it("prefers room outside the rack", () => {
    const rack = { x: 0, y: 220, width: 400, height: 200 };
    const [only] = layoutCallouts([target(1, 60, 260)], area, tag, [rack]);
    expect(only.y + tag.height / 2).toBeLessThan(rack.y);
  });

  it("does not jump around when the hand shakes", () => {
    const first = layoutCallouts(crowd, area, tag);
    const shaken = crowd.map((t) => ({ ...t, anchor: { x: t.anchor.x + 6, y: t.anchor.y - 6 } }));
    expect(layoutCallouts(shaken, area, tag, [], first)).toEqual(first);
  });

  it("still names every bottle when rings leave no room", () => {
    const full = Array.from({ length: 8 }, (_, i) => ({ ...target(i, 200, 150 + i * 60), radius: 200 }));
    expect(new Set(layoutCallouts(full, area, tag).map((c) => `${c.x},${c.y}`)).size).toBe(8);
  });
});
