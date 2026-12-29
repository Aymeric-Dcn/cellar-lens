/** Racks one above the other share a stretch of wall: seen from the ceiling, they are one zone. */
import type { Rack } from "../types";
import { rackSize } from "./rack";

export interface Zone {
  main: Rack;
  /** What hangs above, lies below or sits inside the main rack, from top to bottom. */
  others: Rack[];
}

/** Metres in front of or behind a rack that still belong to its zone. */
const NEAR = 0.3;
const SAME_WALL = 30;

const area = (rack: Rack) => {
  const { width, height } = rackSize(rack);
  return width * height;
};
const turn = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Along the rack, then towards the room, both in metres. */
export function axes(rack: Rack) {
  const angle = (rack.rotation * Math.PI) / 180;
  return {
    along: { x: Math.cos(angle), z: -Math.sin(angle) },
    front: { x: Math.sin(angle), z: Math.cos(angle) },
  };
}

function holds(main: Rack, rack: Rack) {
  const { along, front } = axes(main);
  const [dx, dz] = [rack.x - main.x, rack.z - main.z];
  return (
    turn(main.rotation, rack.rotation) < SAME_WALL &&
    Math.abs(dx * along.x + dz * along.z) < rackSize(main).width / 2000 &&
    Math.abs(dx * front.x + dz * front.z) < NEAR
  );
}

/** Zones in the order you meet them, walking round the room from the left of the entrance. */
export function zonesOf(racks: Rack[]): Zone[] {
  const zones: Zone[] = [];
  for (const rack of [...racks].sort((a, b) => area(b) - area(a) || a.id - b.id)) {
    const zone = zones.find((z) => holds(z.main, rack));
    if (zone) zone.others.push(rack);
    else zones.push({ main: rack, others: [] });
  }
  for (const zone of zones) zone.others.sort((a, b) => b.y - a.y || a.id - b.id);
  const mains = zones.map((z) => z.main);
  const middle = (key: "x" | "z") => (Math.min(...mains.map((r) => r[key])) + Math.max(...mains.map((r) => r[key]))) / 2;
  const [x, z] = [middle("x"), middle("z")];
  // Racks in a single line have no room to walk round: left to right.
  const line = Math.max(...mains.map((r) => Math.abs(r.z - z))) < 0.05;
  const place = (r: Rack) => (line ? r.x : Math.atan2(r.x - x, -(r.z - z)));
  return zones.sort((a, b) => place(a.main) - place(b.main));
}

/** The racks before and after this one: next stretch of wall, or next shelf when there is one wall. */
export function neighbours(zones: Zone[], id: number): [Rack, Rack] | null {
  const stops =
    zones.length === 1
      ? [zones[0].main, ...zones[0].others].sort((a, b) => b.y - a.y || a.id - b.id)
      : zones.map((z) => z.main);
  const at =
    zones.length === 1
      ? stops.findIndex((r) => r.id === id)
      : zones.findIndex((z) => z.main.id === id || z.others.some((r) => r.id === id));
  if (at < 0 || stops.length < 2) return null;
  return [stops[(at + stops.length - 1) % stops.length], stops[(at + 1) % stops.length]];
}
