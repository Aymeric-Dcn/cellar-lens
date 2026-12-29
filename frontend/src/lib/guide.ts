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

/** Offered at a time. More than this and the screen is all name tags. */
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
  result.suggestions.flatMap((s) => pick(cellar, s.wine_id, s.bottle_ids, s.reasons));

/** Every wine at one stage of its life, the most pressing first. */
export const picksAt = (cellar: Cellar, status: Status): Pick[] =>
  cellar.wines
    .filter((w) => w.status === status)
    .sort((a, b) => a.drink_to - b.drink_to || a.id - b.id)
    .flatMap((w) => pick(cellar, w.id, null));

/** Wines thought to be past their best wait behind a button, unless there is nothing else. */
export function splitPast(picks: Pick[]) {
  const past = picks.filter((p) => p.status === "past");
  const fresh = picks.filter((p) => p.status !== "past");
  return fresh.length ? { fresh, past } : { fresh: past, past: [] };
}

/** A few at a time, and how many the next page has. Past the end, it starts again. */
export function pageOf(picks: Pick[], page: number) {
  const pages = Math.max(1, Math.ceil(picks.length / SHOWN));
  const from = (page % pages) * SHOWN;
  return { from, shown: picks.slice(from, from + SHOWN), more: Math.min(SHOWN, Math.max(0, picks.length - from - SHOWN)) };
}

/** The next one, starting over after the last. Null is the view of the whole cellar. */
export const step = (at: number | null, by: 1 | -1, count: number): number | null =>
  count ? (at === null ? (by > 0 ? 0 : count - 1) : (at + by + count) % count) : null;
