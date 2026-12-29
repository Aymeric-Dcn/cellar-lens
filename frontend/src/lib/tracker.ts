/** Finds racks in camera frames from the markers stuck on their corners. */
import { AR } from "js-aruco2";
import type { Rack } from "../types";
import { apply, findHomography, type Matrix3, type Pair } from "./homography";
import { markerCorners, markerOwner, rackSize } from "./rack";

export const DICTIONARY = "ARUCO_MIP_36h12";

export interface TrackedRack {
  rack: Rack;
  /** Millimetres on the rack to pixels in the frame. */
  toFrame: Matrix3;
  markers: number;
}

export type Frame = Pick<ImageData, "width" | "height" | "data">;

export function findRacks(detector: AR.Detector, frame: Frame, racks: Rack[]): TrackedRack[] {
  // The black border has an outer and an inner outline, and both can be read as
  // the same marker. The outer one is the printed size.
  const outlines = new Map<number, AR.Marker>();
  for (const marker of detector.detect(frame)) {
    const other = outlines.get(marker.id);
    if (!other || perimeter(marker) > perimeter(other)) outlines.set(marker.id, marker);
  }
  const pairs = new Map<Rack, Pair[]>();
  for (const marker of outlines.values()) {
    const owner = markerOwner(marker.id, racks);
    if (!owner) continue;
    const known = pairs.get(owner.rack) ?? [];
    markerCorners(owner.rack, owner.corner).forEach((from, i) =>
      known.push({ from, to: marker.corners[i] }),
    );
    pairs.set(owner.rack, known);
  }
  const found: TrackedRack[] = [];
  for (const [rack, list] of pairs) {
    const toFrame = findHomography(list);
    if (toFrame) found.push({ rack, toFrame, markers: list.length / 4 });
  }
  return found;
}

function perimeter({ corners }: AR.Marker): number {
  return corners.reduce((sum, p, i) => {
    const next = corners[(i + 1) % 4];
    return sum + Math.hypot(next.x - p.x, next.y - p.y);
  }, 0);
}

const HOLD_MS = 600;

/** Steadies the overlay: smooths jitter and survives a few missed frames. */
export class Tracker {
  private readonly detector = new AR.Detector({ dictionaryName: DICTIONARY });
  private readonly seen = new Map<number, { tracked: TrackedRack; at: number }>();

  update(frame: Frame, racks: Rack[], now: number): TrackedRack[] {
    for (const fresh of findRacks(this.detector, frame, racks)) {
      const last = this.seen.get(fresh.rack.id);
      const toFrame = last ? blend(last.tracked, fresh, frame.width) : fresh.toFrame;
      this.seen.set(fresh.rack.id, { tracked: { ...fresh, toFrame }, at: now });
    }
    for (const [id, { at }] of this.seen) if (now - at > HOLD_MS) this.seen.delete(id);
    return [...this.seen.values()].map((entry) => entry.tracked);
  }
}

/** Blend where the rack's corners land: averaging raw matrices has no meaning. */
function blend(old: TrackedRack, fresh: TrackedRack, frameWidth: number): Matrix3 {
  const { width, height } = rackSize(fresh.rack);
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const pairs = corners.map((from) => {
    const a = apply(old.toFrame, from);
    const b = apply(fresh.toFrame, from);
    // Follow real movement at once, filter out tremor.
    const moved = Math.hypot(b.x - a.x, b.y - a.y) / frameWidth;
    const k = Math.min(1, 0.25 + moved * 25);
    return { from, to: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } };
  });
  return findHomography(pairs) ?? fresh.toFrame;
}
