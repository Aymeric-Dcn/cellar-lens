/** Bottles of one wine should look alike, even when their colours were noted one by one. */
import type { Bottle } from "../types";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Past this, two colours are simply different: how different no longer matters. */
const FAR = 60;

function gap(a: string, b: string) {
  const [p, q] = [rgb(a), rgb(b)];
  return Math.min(FAR, Math.hypot(...p.map((v, i) => v - q[i])));
}

/** The colour most of the others are close to. An odd one out does not count. */
export function commonColour(colours: string[]): string | undefined {
  let best: string | undefined;
  let least = Infinity;
  for (const colour of colours) {
    const total = colours.reduce((sum, other) => sum + gap(colour, other), 0);
    if (total < least) [best, least] = [colour, total];
  }
  return best;
}

export type Look = { capsule?: string; glass?: string };

/** One capsule and one glass colour for each wine. */
export function wineLooks(bottles: Bottle[]): Map<number, Look> {
  const byWine = new Map<number, Bottle[]>();
  for (const b of bottles)
    if (b.wine_id !== null && !b.opened_at) byWine.set(b.wine_id, [...(byWine.get(b.wine_id) ?? []), b]);
  const seen = (all: Bottle[], part: "capsule" | "glass") => commonColour(all.flatMap((b) => b.look[part] ?? []));
  return new Map([...byWine].map(([id, all]) => [id, { capsule: seen(all, "capsule"), glass: seen(all, "glass") }]));
}
