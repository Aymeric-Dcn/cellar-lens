/** The cellar in numbers. Opened and empty bottles are left out. */
import type { Cellar, Colour, Wine } from "../types";

export interface Stats {
  bottles: number;
  unknown: number;
  empty: number;
  /** Total range in euros, over the bottles whose worth is known. */
  low: number;
  high: number;
  /** Bottles behind that total, and identified ones left out of it. */
  priced: number;
  unpriced: number;
  /** Wines without a value, or whose label is not cut out of its photo yet. */
  toComplete: Wine[];
  finest: Wine[];
  oldest: Wine[];
  colours: { colour: Colour; bottles: number }[];
  /** Bottles to drink soon or past their best, and what they are worth. */
  urgent: { bottles: number; worth: number };
}

const TOP = 5;

export function cellarStats(cellar: Cellar): Stats {
  const inside = cellar.bottles.filter((b) => !b.opened_at);
  const full = inside.filter((b) => !b.empty);
  const count = new Map<number, number>();
  for (const b of full) if (b.wine_id !== null) count.set(b.wine_id, (count.get(b.wine_id) ?? 0) + 1);
  const wines = cellar.wines.filter((w) => count.has(w.id));
  const sum = (list: Wine[], value: (w: Wine) => number) =>
    list.reduce((total, w) => total + value(w) * count.get(w.id)!, 0);
  const priced = wines.filter((w) => w.worth !== null);
  const urgent = wines.filter((w) => w.status === "drink_soon" || w.status === "past");
  const colours = new Map<Colour, number>();
  for (const w of wines) colours.set(w.colour, (colours.get(w.colour) ?? 0) + count.get(w.id)!);
  return {
    bottles: full.length,
    unknown: full.filter((b) => b.wine_id === null).length,
    empty: inside.length - full.length,
    low: sum(priced, (w) => w.value_low ?? w.worth!),
    high: sum(priced, (w) => w.value_high ?? w.worth!),
    priced: sum(priced, () => 1),
    unpriced: sum(wines, () => 1) - sum(priced, () => 1),
    toComplete: cellar.wines.filter(
      (w) => (count.has(w.id) && w.value_low === null) || (!w.label && !!w.photo_ids?.length),
    ),
    finest: [...priced].sort((a, b) => b.worth! - a.worth! || a.id - b.id).slice(0, TOP),
    oldest: wines
      .filter((w) => w.vintage !== null)
      .sort((a, b) => a.vintage! - b.vintage! || a.id - b.id)
      .slice(0, 3),
    colours: [...colours].map(([colour, bottles]) => ({ colour, bottles })).sort((a, b) => b.bottles - a.bottles),
    urgent: { bottles: sum(urgent, () => 1), worth: sum(urgent, (w) => w.worth ?? 0) },
  };
}
