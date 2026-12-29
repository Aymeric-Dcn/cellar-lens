import { describe, expect, it } from "vitest";
import { type Box, elbow, layoutCallouts, nearestOn } from "./callouts";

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

describe("elbow", () => {
  const box = { x: 200, y: 100, width: 100, height: 40 };

  it("bends once, at 45 degrees, and ends on the tag", () => {
    for (const anchor of [{ x: 50, y: 200 }, { x: 180, y: 400 }, { x: 400, y: 20 }, { x: 230, y: 300 }]) {
      const line = elbow(box, anchor, 10);
      expect(line).toHaveLength(3);
      const angles = line.slice(1).map((p, i) => Math.abs((Math.atan2(p.y - line[i].y, p.x - line[i].x) * 180) / Math.PI) % 90);
      expect(angles.map(Math.round).sort((a, b) => a - b)).toEqual([0, 45]);
      const end = line[2];
      expect(nearestOn(box, end)).toEqual(end);
      expect(Math.hypot(line[0].x - anchor.x, line[0].y - anchor.y)).toBeCloseTo(10);
    }
  });

  it("goes straight when there is no room to bend", () => {
    expect(elbow(box, { x: 290, y: 160 }, 5)).toEqual([{ x: 290, y: 155 }, { x: 290, y: 140 }]);
  });
});
