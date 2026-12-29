/** Wines that go together: same grape, same place, same hands. */
import type { Cellar, Wine } from "../types";
import { grapesOf } from "./grapes";
import { originOf, plain } from "./origin";

export const LINKS = ["area", "appellation", "grape", "producer"] as const;
export type Link = (typeof LINKS)[number];

/** Wines with at least one full bottle, and how many. */
export function fullBottles(cellar: Cellar): Map<number, number> {
  const count = new Map<number, number>();
  for (const b of cellar.bottles)
    if (b.wine_id !== null && !b.opened_at && !b.empty) count.set(b.wine_id, (count.get(b.wine_id) ?? 0) + 1);
  return count;
}

const appellation = (w: Wine) => originOf(w)?.place ?? plain(w.appellation);

export function linked(a: Wine, b: Wine, link: Link): boolean {
  switch (link) {
    case "area": {
      const [x, y] = [originOf(a), originOf(b)];
      return !!x && x.country === y?.country && x.area === y.area;
    }
    case "appellation":
      return !!appellation(a) && appellation(a) === appellation(b);
    case "grape": {
      const mine = grapesOf(a);
      return grapesOf(b).some((g) => mine.includes(g));
    }
    case "producer":
      return !!a.producer && plain(a.producer) === plain(b.producer);
  }
}

export function kin(cellar: Cellar, wine: Wine, link: Link): Wine[] {
  const inside = fullBottles(cellar);
  return cellar.wines.filter((w) => w.id !== wine.id && inside.has(w.id) && linked(wine, w, link));
}

const POINTS: Record<Link, number> = { producer: 3, appellation: 3, grape: 0, area: 1 };

/** The most alike first, each with the strongest reason why. */
export function closest(cellar: Cellar, wine: Wine, count = 4): { wine: Wine; link: Link }[] {
  const inside = fullBottles(cellar);
  const mine = grapesOf(wine);
  return cellar.wines
    .filter((w) => w.id !== wine.id && inside.has(w.id))
    .flatMap((w) => {
      const links = LINKS.filter((l) => linked(wine, w, l));
      if (!links.length) return [];
      const theirs = grapesOf(w);
      const shared = theirs.filter((g) => mine.includes(g)).length;
      const alike = shared ? (3 * shared) / new Set([...mine, ...theirs]).size : 0;
      const score = links.reduce((sum, l) => sum + POINTS[l], alike) + (w.colour === wine.colour ? 2 : 0);
      const link = (["producer", "appellation", "grape", "area"] as const).find((l) => links.includes(l))!;
      return [{ wine: w, link, score }];
    })
    .sort((a, b) => b.score - a.score || a.wine.id - b.wine.id)
    .slice(0, count)
    .map(({ wine: w, link }) => ({ wine: w, link }));
}
