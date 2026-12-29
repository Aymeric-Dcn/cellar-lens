/**
 * Rack geometry, in millimetres on the front face.
 * The origin is the top-left corner of the slots, x goes right and y goes down.
 */
import type { Rack, RackIn, Slot } from "../types";
import type { Point } from "./homography";

type Dimensions = Pick<RackIn, "rows" | "cols" | "staggered" | "slot_w_mm" | "slot_h_mm">;

export function rackSize(rack: Dimensions): { width: number; height: number } {
  return {
    width: (rack.cols + (rack.staggered ? 0.5 : 0)) * rack.slot_w_mm,
    height: rack.rows * rack.slot_h_mm,
  };
}

const shift = (rack: Dimensions, row: number) => (rack.staggered && row % 2 === 1 ? 0.5 : 0);

export function slotCentre(rack: Dimensions, row: number, col: number): Point {
  return {
    x: (col + 0.5 + shift(rack, row)) * rack.slot_w_mm,
    y: (row + 0.5) * rack.slot_h_mm,
  };
}

export const isMissing = (rack: Pick<RackIn, "missing">, row: number, col: number) =>
  rack.missing.some(([r, c]) => r === row && c === col);

export function slotAt(rack: Rack, point: Point): Slot | null {
  const row = Math.floor(point.y / rack.slot_h_mm);
  const col = Math.floor(point.x / rack.slot_w_mm - shift(rack, row));
  if (row < 0 || col < 0 || row >= rack.rows || col >= rack.cols || isMissing(rack, row, col))
    return null;
  return { rack_id: rack.id, row, col };
}

/* Markers ------------------------------------------------------------------ */

export const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
/** The dictionary has 250 markers, enough for 62 racks. */
const MAX_RACKS = 62;

export const markerId = (rackId: number, corner: number) => (rackId % MAX_RACKS) * 4 + corner;

export function markerOwner(id: number, racks: Rack[]): { rack: Rack; corner: number } | null {
  const rack = racks.find((r) => r.id % MAX_RACKS === Math.floor(id / 4));
  return rack ? { rack, corner: id % 4 } : null;
}

/** White margin printed around the black square: one cell out of eight. */
export const markerMargin = (markerMm: number) => markerMm / 8;

/**
 * Where the black square's corners are, clockwise from its top-left.
 * Each printed square is stuck beside the rack, touching its side edge, and
 * level with the top (or bottom) of the slots. Where racks touch each other,
 * the squares are cards that cover four empty slots instead.
 */
export function markerCorners(rack: Rack, corner: number): Point[] {
  const { width, height } = rackSize(rack);
  const size = rack.marker_mm;
  if (rack.marker_slots) {
    const [row, col] = rack.marker_slots[corner];
    const centre = slotCentre(rack, row, col);
    return square(centre.x - size / 2, centre.y - size / 2, size);
  }
  const margin = markerMargin(size);
  const right = corner === 1 || corner === 2;
  const bottom = corner >= 2;
  const x = right ? width + margin : -margin - size;
  const y = bottom ? height - margin - size : margin;
  return square(x, y, size);
}

const square = (x: number, y: number, size: number): Point[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

/** The empty slot nearest to each corner: far apart markers aim better. Null if under four. */
export function suggestMarkerSlots(
  rack: Dimensions & Pick<RackIn, "missing">,
  isTaken: (row: number, col: number) => boolean,
): [number, number][] | null {
  const free: [number, number][] = [];
  for (let row = 0; row < rack.rows; row++)
    for (let col = 0; col < rack.cols; col++)
      if (!isMissing(rack, row, col) && !isTaken(row, col)) free.push([row, col]);
  if (free.length < 4) return null;
  const { width, height } = rackSize(rack);
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  return corners.map((corner) => {
    const reach = ([row, col]: [number, number]) => {
      const p = slotCentre(rack, row, col);
      return Math.hypot(p.x - corner.x, p.y - corner.y);
    };
    const best = free.reduce((a, b) => (reach(b) < reach(a) ? b : a));
    free.splice(free.indexOf(best), 1);
    return best;
  });
}
