/** What the cellar says about whoever filled it. Full bottles only. */
import type { Cellar, Wine } from "../types";
import { grapesOf } from "./grapes";
import { fullBottles } from "./kin";
import { kilometres, originOf } from "./origin";

export interface Share {
  name: string;
  bottles: number;
}
export interface Column {
  label: string;
  value: number;
}

const BANDS = [10, 20, 50, 100];
const YEARS_AHEAD = 15;

const add = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n);
const ranked = (map: Map<string, number>): Share[] =>
  [...map].map(([name, bottles]) => ({ name, bottles })).sort((a, b) => b.bottles - a.bottles || a.name.localeCompare(b.name));

export function insights(cellar: Cellar) {
  const count = fullBottles(cellar);
  const wines = cellar.wines.filter((w) => count.has(w.id));
  const n = (w: Wine) => count.get(w.id)!;
  const known = wines.reduce((sum, w) => sum + n(w), 0);
  const all = cellar.bottles.filter((b) => !b.opened_at && !b.empty).length;

  const grapes = new Map<string, number>();
  const inBlend = new Map<string, number>();
  const producers = new Map<string, number>();
  for (const w of wines) {
    const names = grapesOf(w);
    // Labels rarely give the blend, so its grapes share the bottle equally.
    for (const g of names) {
      add(grapes, g, n(w) / names.length);
      add(inBlend, g, n(w));
    }
    if (w.producer) add(producers, w.producer, n(w));
  }

  const vintages = new Map<number, number>();
  for (const w of wines) if (w.vintage) vintages.set(w.vintage, (vintages.get(w.vintage) ?? 0) + n(w));
  const years = [...vintages.keys()].sort((a, b) => a - b);
  const byVintage: Column[] = years.length
    ? Array.from({ length: years.at(-1)! - years[0] + 1 }, (_, i) => ({ label: String(years[0] + i), value: vintages.get(years[0] + i) ?? 0 }))
    : [];

  const priced = wines.filter((w) => w.worth !== null).sort((a, b) => b.worth! - a.worth! || a.id - b.id);
  const total = priced.reduce((sum, w) => sum + w.worth! * n(w), 0);
  const pricedBottles = priced.reduce((sum, w) => sum + n(w), 0);
  const byPrice: Column[] = [0, ...BANDS].map((low, i) => {
    const high = BANDS[i] ?? Infinity;
    return {
      label: i === 0 ? `< ${high}` : high === Infinity ? `${low} +` : `${low}-${high}`,
      value: priced.filter((w) => w.worth! >= low && w.worth! < high).reduce((sum, w) => sum + n(w), 0),
    };
  });
  // The dearest tenth of the bottles, one by one.
  const dear = priced.flatMap((w) => Array<number>(n(w)).fill(w.worth!)).slice(0, Math.max(1, Math.round(pricedBottles / 10)));

  // Wines without a vintage are sold ready, so they would crowd the first years.
  const byPeak: Column[] = Array.from({ length: YEARS_AHEAD }, (_, i) => {
    const year = cellar.year + i;
    const ready = wines.filter((w) => w.vintage && w.peak_from <= year && year <= w.peak_to);
    return { label: String(year), value: ready.reduce((sum, w) => sum + n(w), 0) };
  });
  const bestYear = byPeak.reduce((best, c) => (c.value > best.value ? c : best), byPeak[0]);

  const from = wines.flatMap((w) => originOf(w) ?? []);
  let farthest: { km: number; a: string; b: string } | null = null;
  for (const a of from)
    for (const b of from) {
      const km = kilometres(a.at, b.at);
      if (a.place && b.place && km > (farthest?.km ?? 0)) farthest = { km, a: a.place, b: b.place };
    }

  const dated = wines.filter((w) => w.vintage);
  return {
    all,
    known,
    wines: wines.length,
    total,
    average: pricedBottles ? total / pricedBottles : null,
    grapes: ranked(grapes),
    /** Grapes found in a single bottle. */
    rare: ranked(inBlend).filter((g) => g.bottles === 1).map((g) => g.name),
    producers: ranked(producers),
    byVintage,
    byPrice,
    byPeak,
    bestYear: bestYear?.value ? bestYear : null,
    /** Share of the total held by the dearest tenth of the bottles. */
    topShare: total ? dear.reduce((sum, v) => sum + v, 0) / total : null,
    most: wines.length ? wines.reduce((a, b) => (n(b) > n(a) ? b : a)) : null,
    mostCount: Math.max(0, ...count.values()),
    keeper: dated.length ? dated.reduce((a, b) => (b.drink_to > a.drink_to ? b : a)) : null,
    oldest: dated.length ? dated.reduce((a, b) => (b.vintage! < a.vintage! ? b : a)) : null,
    farthest,
    litres: all * 0.75,
    metres: all * 0.3,
    weeks: all,
  };
}
