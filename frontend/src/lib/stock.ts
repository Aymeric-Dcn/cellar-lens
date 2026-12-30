/** What is running out, and what was drunk. */
import type { Bottle, Cellar, Wine } from "../types";

/** last: one left of several. low: few left of many. single: there was only ever one. */
export type Level = "last" | "low" | "single";
export interface Stock {
  wine: Wine;
  left: number;
  /** Full bottles drunk so far. */
  drunk: number;
  level: Level | null;
}

export function levelOf(left: number, drunk: number): Level | null {
  if (left === 1) return drunk ? "last" : "single";
  if ((left === 2 && drunk >= 1) || (left === 3 && drunk >= 3)) return "low";
  return null;
}

/** Souvenirs are neither left nor drunk: many were empty long before the app. */
export function stockOf(cellar: Cellar): Map<number, Stock> {
  const stock = new Map<number, Stock>(cellar.wines.map((wine) => [wine.id, { wine, left: 0, drunk: 0, level: null }]));
  for (const b of cellar.bottles) {
    const found = b.wine_id === null || b.empty ? undefined : stock.get(b.wine_id);
    if (!found) continue;
    if (b.opened_at) found.drunk += 1;
    else found.left += 1;
  }
  for (const s of stock.values()) s.level = levelOf(s.left, s.drunk);
  return stock;
}

export function lastDrunk(bottles: Bottle[], wineId: number): string | null {
  return bottles.reduce<string | null>((last, b) => (b.wine_id === wineId && b.opened_at && !b.empty && (!last || b.opened_at > last) ? b.opened_at : last), null);
}
