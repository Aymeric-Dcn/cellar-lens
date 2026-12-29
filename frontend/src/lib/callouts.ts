/** Places the name tags of the camera view so that they never overlap. */
import type { Point } from "./homography";

export interface Callout {
  id: number;
  anchor: Point;
  side: "left" | "right";
  /** Vertical centre of the tag. */
  y: number;
}

export interface Frame {
  top: number;
  bottom: number;
  /** Vertical distance between two tags on the same side. */
  gap: number;
}

export function layoutCallouts(targets: { id: number; anchor: Point }[], frame: Frame): Callout[] {
  // Half on each side, so lines run outwards instead of crossing the rack.
  const byX = [...targets].sort((a, b) => a.anchor.x - b.anchor.x || a.id - b.id);
  const half = Math.ceil(byX.length / 2);
  return [
    ...column(byX.slice(0, half), "left", frame),
    ...column(byX.slice(half), "right", frame),
  ];
}

function column(
  targets: { id: number; anchor: Point }[],
  side: Callout["side"],
  { top, bottom, gap }: Frame,
): Callout[] {
  // Sorting by height keeps the lines of one side from crossing each other.
  const tags = [...targets]
    .sort((a, b) => a.anchor.y - b.anchor.y || a.id - b.id)
    .map((t) => ({ ...t, side, y: t.anchor.y }));
  let floor = top;
  for (const tag of tags) {
    tag.y = Math.max(tag.y, floor);
    floor = tag.y + gap;
  }
  let ceiling = bottom;
  for (const tag of tags.reverse()) {
    tag.y = Math.min(tag.y, ceiling);
    ceiling = tag.y - gap;
  }
  return tags.reverse();
}
