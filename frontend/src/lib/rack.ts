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

export function slotAt(rack: Rack, point: Point): Slot | null {
  const row = Math.floor(point.y / rack.slot_h_mm);
  const col = Math.floor(point.x / rack.slot_w_mm - shift(rack, row));
  if (row < 0 || col < 0 || row >= rack.rows || col >= rack.cols) return null;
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
 * level with the top (or bottom) of the slots. Nothing covers a bottle.
 */
export function markerCorners(rack: Rack, corner: number): Point[] {
  const { width, height } = rackSize(rack);
  const size = rack.marker_mm;
  const margin = markerMargin(size);
  const right = corner === 1 || corner === 2;
  const bottom = corner >= 2;
  const x = right ? width + margin : -margin - size;
  const y = bottom ? height - margin - size : margin;
  return [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
  ];
}
