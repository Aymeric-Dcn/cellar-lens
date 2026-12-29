/** Finds the same wine entered twice under slightly different names. */
import type { Wine } from "../types";

type Named = Pick<Wine, "producer" | "name" | "appellation" | "vintage">;

/** Words that do not tell two wines apart: estates, styles and small words. */
const COMMON = new Set(
  ("chateau domaine maison clos cave caves vignoble vignobles les des the and par sur vin wine cuvee grand grande cru " +
    "premier 1er brut extra sec demi doux rose rouge blanc blancs noir noirs champagne cremant reserve tradition " +
    "aoc aop igp appellation controlee origine protegee").split(" "),
);

const words = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
const telling = (text: string) => words(text).filter((w) => !COMMON.has(w));

/** One typing or reading mistake is allowed in a long word. */
function alike(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1);
}

/** Share of the shorter list found in the other. */
function overlap(a: string[], b: string[]): number {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.filter((w) => long.some((other) => alike(w, other))).length / short.length;
}

export function mayBeSame(a: Named, b: Named): boolean {
  if (a.vintage !== null && b.vintage !== null && a.vintage !== b.vintage) return false;
  const estates = [a, b].map((w) => telling(w.producer || w.name));
  if (!estates[0].length || !estates[1].length || overlap(estates[0], estates[1]) < 0.6) return false;
  // What is left once the estate and the appellation are taken out is the cuvée.
  const cuvees = [a, b].map((w) => {
    const known = [...words(a.producer), ...words(b.producer), ...words(a.appellation), ...words(b.appellation)];
    return telling(w.name).filter((word) => !known.some((k) => alike(k, word)));
  });
  if (!cuvees[0].length && !cuvees[1].length) return true;
  if (!cuvees[0].length || !cuvees[1].length) return !a.producer || !b.producer;
  return overlap(cuvees[0], cuvees[1]) >= 0.5;
}

/** Pairs worth a look, leaving out those someone already told apart. */
export function lookAlikes(wines: Wine[]): [Wine, Wine][] {
  return wines.flatMap((a, i) =>
    wines.slice(i + 1).filter((b) => !a.not_same.includes(b.id) && mayBeSame(a, b)).map((b): [Wine, Wine] => [a, b]),
  );
}

export const CHECKED = ["producer", "name", "appellation", "vintage", "colour"] as const;
export type Checked = (typeof CHECKED)[number];

/**
 * What a second reading of the label says differently. Accents, case and blanks do not count,
 * nor words already written in another field: an estate is often read as the wine's name.
 */
export function differences(wine: Pick<Wine, Checked>, read: Pick<Wine, Checked>): Checked[] {
  const plain = (v: unknown) => words(String(v)).join(" ");
  const written = words([wine.producer, wine.name, wine.appellation].join(" "));
  return CHECKED.filter((key) => {
    const [ours, theirs] = [wine[key], read[key]];
    if (key !== "vintage" && key !== "colour" && words(String(theirs)).every((w) => written.includes(w))) return false;
    return theirs !== null && theirs !== "" && plain(ours ?? "") !== plain(theirs);
  });
}
