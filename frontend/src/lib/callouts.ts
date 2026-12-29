/**
 * Places the name tags of the camera view.
 *
 * On a phone the rack fills the screen, so tags have to go wherever there is
 * room. We try a grid of positions, drop those that would hide a ring, and
 * give each bottle one so that the lines are as short as possible. Shortest
 * lines also never cross, since uncrossing two lines always shortens them.
 */
import type { Point } from "./homography";

export interface Target {
  id: number;
  anchor: Point;
  radius: number;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Callout extends Box {
  id: number;
}

const GAP = 8;
/** Pixels of extra line we accept rather than cover the rack, or make a tag jump. */
const COVERS_RACK = 90;
const STAYS_PUT = 60;

export const nearestOn = (box: Box, p: Point): Point => ({
  x: Math.min(Math.max(p.x, box.x), box.x + box.width),
  y: Math.min(Math.max(p.y, box.y), box.y + box.height),
});
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function layoutCallouts(
  targets: Target[],
  area: Box,
  tag: { width: number; height: number },
  racks: Box[] = [],
  previous: Callout[] = [],
): Callout[] {
  const places = candidates(area, tag);
  const clear = places.filter((box) => {
    // A tag already there may stay a little closer, or it would flicker at the limit.
    const held = previous.some((c) => c.x === box.x && c.y === box.y);
    const room = held ? 0 : 12;
    return targets.every((t) => distance(nearestOn(box, t.anchor), t.anchor) > t.radius + room);
  });
  // Rings everywhere: hiding one is better than leaving a bottle without a name.
  const spots = clear.length >= targets.length ? clear : places;
  const shown = targets.slice(0, spots.length);
  const before = new Map(previous.map((c) => [c.id, c]));

  const cost = (t: Target, box: Box) => {
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const covers = racks.some((r) => distance(nearestOn(r, middle), middle) === 0);
    const old = before.get(t.id);
    const same = old && old.x === box.x && old.y === box.y;
    return distance(nearestOn(box, t.anchor), t.anchor) + (covers ? COVERS_RACK : 0) - (same ? STAYS_PUT : 0);
  };

  const chosen: number[] = [];
  for (const target of shown) {
    let best = -1;
    for (let i = 0; i < spots.length; i++) {
      if (chosen.includes(i)) continue;
      if (best < 0 || cost(target, spots[i]) < cost(target, spots[best])) best = i;
    }
    chosen.push(best);
  }
  // Swap pairs while it shortens the total. Eight tags at most, so this is instant.
  for (let improved = true; improved; ) {
    improved = false;
    for (let a = 0; a < shown.length; a++)
      for (let b = a + 1; b < shown.length; b++) {
        const now = cost(shown[a], spots[chosen[a]]) + cost(shown[b], spots[chosen[b]]);
        const swapped = cost(shown[a], spots[chosen[b]]) + cost(shown[b], spots[chosen[a]]);
        if (swapped < now - 1e-6) {
          [chosen[a], chosen[b]] = [chosen[b], chosen[a]];
          improved = true;
        }
      }
  }
  return shown.map((t, i) => ({ id: t.id, ...spots[chosen[i]] }));
}

function candidates(area: Box, tag: { width: number; height: number }): Box[] {
  const columns = Math.max(1, Math.floor((area.width + GAP) / (tag.width + GAP)));
  const rows = Math.max(1, Math.floor((area.height + GAP) / (tag.height + GAP)));
  const stepX = columns > 1 ? (area.width - tag.width) / (columns - 1) : 0;
  const stepY = rows > 1 ? (area.height - tag.height) / (rows - 1) : 0;
  return Array.from({ length: rows * columns }, (_, i) => ({
    x: area.x + (i % columns) * stepX,
    y: area.y + Math.floor(i / columns) * stepY,
    ...tag,
  }));
}
