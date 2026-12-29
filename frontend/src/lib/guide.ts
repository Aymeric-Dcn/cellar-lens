/** The bottles to walk through: the best ones for a dish, or those to drink soon. */
import type { Bottle, Cellar, Recommendation, Status, Wine } from "../types";

export interface Pick {
  bottle: Bottle;
  wine: Wine;
  /** The cellar it is kept in. */
  place: string;
  pairing: "classic_pairing" | "great_pairing" | "good_pairing" | null;
  status: Status;
}

/** More than this and the screen is all name tags. */
export const SHOWN = 5;

const pick = (cellar: Cellar, wineId: number, bottleIds: number[] | null, reasons: string[] = []): Pick[] => {
  const wine = cellar.wines.find((w) => w.id === wineId);
  // One bottle of each wine, and only where the camera can go.
  const bottle = cellar.bottles.find(
    (b) => b.wine_id === wineId && b.rack_id !== null && !b.opened_at && !b.empty && (!bottleIds || bottleIds.includes(b.id)),
  );
  const rack = cellar.racks.find((r) => r.id === bottle?.rack_id);
  if (!wine || !bottle || !rack) return [];
  const pairing = (reasons.find((r) => r.endsWith("_pairing")) ?? null) as Pick["pairing"];
  return [{ bottle, wine, place: rack.place, pairing, status: wine.status }];
};

export const bestPicks = (cellar: Cellar, result: Recommendation): Pick[] =>
  result.suggestions.flatMap((s) => pick(cellar, s.wine_id, s.bottle_ids, s.reasons)).slice(0, SHOWN);

export const soonPicks = (cellar: Cellar): Pick[] =>
  cellar.wines
    .filter((w) => w.status === "drink_soon")
    .sort((a, b) => a.drink_to - b.drink_to || a.id - b.id)
    .flatMap((w) => pick(cellar, w.id, null));

/** The next one, starting over after the last. Null is the view of the whole cellar. */
export const step = (at: number | null, by: 1 | -1, count: number): number | null =>
  count ? (at === null ? (by > 0 ? 0 : count - 1) : (at + by + count) % count) : null;
