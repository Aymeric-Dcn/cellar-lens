/** Bottles bought together are stored together: find them, so one photo identifies them all. */
import type { Bottle, Cellar } from "../types";

const look = (b: Bottle) => [b.look.capsule, b.look.glass, b.flipped].join();

/** Still to identify. Empty bottles can have a label, but nobody has to give them one. */
export const isUnknown = (b: Bottle) => b.wine_id === null && !b.opened_at && !b.empty && !b.reading_id;

/** Labels photographed and not read yet, oldest first, with their bottles. */
export function toRead(bottles: Bottle[]): { id: string; bottles: Bottle[] }[] {
  const found = new Map<string, Bottle[]>();
  for (const b of bottles) if (b.reading_id) found.set(b.reading_id, [...(found.get(b.reading_id) ?? []), b]);
  return [...found].map(([id, all]) => ({ id, bottles: all }));
}

/**
 * Unidentified bottles that look like this one and touch it, or touch one that
 * does, and so on. Diagonals count. The bottle itself comes first.
 */
export function similarNeighbours(bottles: Bottle[], start: Bottle): Bottle[] {
  // From behind, all bottles are alike: that says nothing about the wine.
  if (start.rack_id === null || (start.flipped && !start.look.capsule)) return [start];
  const places = new Map(
    bottles
      .filter((b) => isUnknown(b) && b.rack_id === start.rack_id && look(b) === look(start))
      .map((b) => [`${b.row}:${b.col}`, b]),
  );
  places.delete(`${start.row}:${start.col}`);
  const group = [start];
  for (const { row, col } of group)
    for (let r = row! - 1; r <= row! + 1; r++)
      for (let c = col! - 1; c <= col! + 1; c++) {
        const next = places.get(`${r}:${c}`);
        if (!next) continue;
        places.delete(`${r}:${c}`);
        group.push(next);
      }
  return group;
}

/** The next bottle to identify: same rack first, in reading order. */
export function nextUnknown(cellar: Cellar, after: Bottle): Bottle | null {
  const order = new Map(cellar.racks.map((r, i) => [r.id, i]));
  const here = order.get(after.rack_id ?? -1) ?? 0;
  const rank = (b: Bottle) => {
    const rack = order.get(b.rack_id ?? -1) ?? order.size;
    const turn = (rack - here + order.size + 1) % (order.size + 1);
    return turn * 1e6 + (b.row ?? 0) * 1e3 + (b.col ?? 0);
  };
  return cellar.bottles
    .filter((b) => isUnknown(b) && b.id !== after.id)
    .reduce<Bottle | null>((best, b) => (!best || rank(b) < rank(best) ? b : best), null);
}

/** Is the point inside this outline? Counts how many sides a line to its right crosses. */
export function inPolygon(p: { x: number; y: number }, outline: { x: number; y: number }[]): boolean {
  let inside = false;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}
