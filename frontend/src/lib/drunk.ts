import type { Bottle } from "../types";

/** A bottle we drank, kept empty, then threw away was still drunk only once. */
export function drunkOnce(bottles: Bottle[]): Bottle[] {
  const gone = bottles.filter((b) => b.opened_at);
  const spot = (b: Bottle) => [b.wine_id, b.rack_id, b.row, b.col].join();
  const drunk = new Set(gone.filter((b) => !b.empty && b.rack_id !== null).map(spot));
  return gone.filter((b) => !b.empty || !drunk.has(spot(b)));
}
