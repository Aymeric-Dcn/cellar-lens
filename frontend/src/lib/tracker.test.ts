import { AR } from "js-aruco2";
import { describe, expect, it } from "vitest";
import { apply, invert, type Matrix3 } from "./homography";
import { markerCorners, markerId, slotCentre } from "./rack";
import { rack } from "./fixtures";
import { DICTIONARY, findRacks, Tracker } from "./tracker";

/** Draws the rack's markers through a perspective, as a camera would see them. */
function photograph(toFrame: Matrix3, corners = [0, 1, 2, 3], width = 800, height = 600, drawn = rack) {
  const data = new Uint8ClampedArray(width * height * 4);
  const toRack = invert(toFrame)!;
  const { codeList } = new AR.Dictionary(DICTIONARY);
  const squares = corners.map((corner) => ({
    code: codeList[markerId(rack.id, corner)],
    origin: markerCorners(drawn, corner)[0],
  }));
  const cell = rack.marker_mm / 8;

  const shade = (x: number, y: number) => {
    const p = apply(toRack, { x, y });
    for (const { code, origin } of squares) {
      const col = Math.floor((p.x - origin.x) / cell);
      const row = Math.floor((p.y - origin.y) / cell);
      if (col < -1 || row < -1 || col > 8 || row > 8) continue;
      if (col === -1 || row === -1 || col === 8 || row === 8) return 255;
      const inside = col >= 1 && row >= 1 && col <= 6 && row <= 6;
      return inside && code[(row - 1) * 6 + col - 1] === "1" ? 255 : 0;
    }
    return 200;
  };
  // Nine samples per pixel: real lenses do not produce jagged edges.
  const samples = [1 / 6, 1 / 2, 5 / 6].flatMap((x) => [1 / 6, 1 / 2, 5 / 6].map((y) => [x, y]));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light = samples.reduce((sum, [dx, dy]) => sum + shade(x + dx, y + dy), 0) / 9;
      const i = (y * width + x) * 4;
      data.set([light, light, light, 255], i);
    }
  }
  return { width, height, data };
}

const views: [string, Matrix3][] = [
  ["straight on", [1.3, 0, 130, 0, 1.3, 110, 0, 0, 1]],
  ["from the side", [1.35, 0.05, 130, 0.12, 1.3, 90, 0.0004, 0.0001, 1]],
  ["tilted phone", [1.15, -0.35, 230, 0.35, 1.15, 80, 0, 0, 1]],
];

const detector = new AR.Detector({ dictionaryName: DICTIONARY });

function worstError(found: Matrix3, truth: Matrix3) {
  let worst = 0;
  for (let row = 0; row < rack.rows; row++)
    for (let col = 0; col < rack.cols; col++) {
      const centre = slotCentre(rack, row, col);
      const a = apply(found, centre);
      const b = apply(truth, centre);
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
    }
  return worst;
}

describe("findRacks", () => {
  it.each(views)("lands on every slot, %s", (_name, truth) => {
    const [found] = findRacks(detector, photograph(truth), [rack]);
    expect(found.markers).toBe(4);
    // A slot is about 130 px wide here.
    expect(worstError(found.toFrame, truth)).toBeLessThan(4);
  });

  it("still works when two markers are out of sight", () => {
    const [found] = findRacks(detector, photograph(views[0][1], [0, 2]), [rack]);
    expect(found.markers).toBe(2);
    expect(worstError(found.toFrame, views[0][1])).toBeLessThan(8);
  });

  it("works with marker cards inside the slots", () => {
    const cards = { ...rack, marker_slots: [[0, 0], [0, 3], [2, 3], [2, 1]] as [number, number][] };
    const [found] = findRacks(detector, photograph(views[1][1], [0, 1, 2, 3], 800, 600, cards), [cards]);
    expect(found.markers).toBeGreaterThanOrEqual(3);
    expect(worstError(found.toFrame, views[1][1])).toBeLessThan(6);
  });

  it("ignores markers of racks it does not know", () => {
    expect(findRacks(detector, photograph(views[0][1]), [{ ...rack, id: 9 }])).toEqual([]);
  });
});

describe("Tracker", () => {
  it("holds through a missed frame, then lets go", () => {
    const tracker = new Tracker();
    const blank = { width: 800, height: 600, data: new Uint8ClampedArray(800 * 600 * 4).fill(200) };
    expect(tracker.update(photograph(views[0][1]), [rack], 0)).toHaveLength(1);
    expect(tracker.update(blank, [rack], 300)).toHaveLength(1);
    expect(tracker.update(blank, [rack], 1000)).toHaveLength(0);
  });
});
