/** What can be done without a signal, and how the cellar looks once it is done. */
import type { Bottle, Cellar, Slot } from "../types";

export type Change =
  | { kind: "open"; id: number; rating: number | null; note: string; keep: boolean }
  | { kind: "restore"; id: number }
  | { kind: "move"; id: number; slot: Slot | null }
  | { kind: "empty"; ids: number[]; empty: boolean }
  | { kind: "delete"; id: number }
  | { kind: "add"; wine_id: number; slots: Slot[]; unplaced: number }
  | { kind: "shop"; id: number; wanted: boolean }
  | { kind: "reading"; slots: Slot[]; unplaced: number; photos: ArrayBuffer[] };

export interface Waiting {
  /** Their order, and the base of the ids of the bottles they create. */
  n: number;
  /** Lets the server recognise a change it has already made. */
  key: string;
  at: string;
  change: Change;
  /** It may have reached the server, even without an answer. */
  tried?: boolean;
  /** The server said no: someone has to look at it. */
  refused?: number;
}

/** Bottles the server does not know yet have negative ids. */
export const localId = (n: number, i = 0) => -(n * 1000 + i + 1);
export const localReading = (key: string) => `local-${key}`;

const inSlot = (bottles: Bottle[], slot: Slot) =>
  bottles.find((b) => !b.opened_at && b.rack_id === slot.rack_id && b.row === slot.row && b.col === slot.col);
const placeOf = (b: Bottle) => ({ rack_id: b.rack_id, row: b.row, col: b.col });
const nowhere = { rack_id: null, row: null, col: null };

/** The same rules as the server, for the time it cannot be asked. */
export function applied(cellar: Cellar, waiting: Waiting[]): Cellar {
  const todo = waiting.filter((w) => w.refused === undefined);
  if (!todo.length) return cellar;
  let bottles = cellar.bottles.map((b) => ({ ...b }));
  const wanted = new Map<number, boolean>();
  for (const { n, key, at, change } of todo) {
    const stamp = at.replace("Z", "");
    const blank = (i: number, more: Partial<Bottle>): Bottle => ({
      id: localId(n, i), wine_id: null, ...nowhere, added_at: stamp, opened_at: null, rating: null, tasting_note: "", look: {}, flipped: false, empty: false, photo_ids: [], ...more,
    });
    const bottle = "id" in change && change.kind !== "shop" ? bottles.find((b) => b.id === change.id) : undefined;
    switch (change.kind) {
      case "open":
        if (!bottle) break;
        if (change.keep && !bottle.opened_at && !bottle.empty)
          bottles.push(blank(0, { wine_id: bottle.wine_id, ...placeOf(bottle), look: bottle.look, flipped: bottle.flipped, reading_id: bottle.reading_id, empty: true }));
        if (!bottle.opened_at && !bottle.empty && bottle.wine_id !== null) wanted.set(bottle.wine_id, true);
        Object.assign(bottle, { opened_at: bottle.opened_at ?? stamp, rating: change.rating, tasting_note: change.note });
        break;
      case "restore":
        if (!bottle) break;
        if (!bottle.empty && bottle.rack_id !== null)
          bottles = bottles.filter((b) => !(b.empty && !b.opened_at && b.wine_id === bottle.wine_id && b.rack_id === bottle.rack_id && b.row === bottle.row && b.col === bottle.col));
        Object.assign(bottle, { opened_at: null, rating: null, tasting_note: "" });
        break;
      case "move": {
        if (!bottle) break;
        const other = change.slot && inSlot(bottles, change.slot);
        if (other && other !== bottle) Object.assign(other, placeOf(bottle));
        Object.assign(bottle, change.slot ?? nowhere);
        break;
      }
      case "empty":
        for (const b of bottles) if (change.ids.includes(b.id)) b.empty = change.empty;
        break;
      case "delete":
        bottles = bottles.filter((b) => b.id !== change.id);
        break;
      case "shop":
        wanted.set(change.id, change.wanted);
        break;
      case "add":
      case "reading": {
        const label = change.kind === "add" ? { wine_id: change.wine_id, reading_id: null } : { reading_id: localReading(key) };
        change.slots.forEach((slot, i) => {
          const here = inSlot(bottles, slot);
          if (here?.wine_id === null) Object.assign(here, label);
          else if (!here) bottles.push(blank(i, { ...slot, ...label }));
        });
        for (let i = 0; i < change.unplaced; i++) bottles.push(blank(change.slots.length + i, label));
      }
    }
  }
  const wines = wanted.size ? cellar.wines.map((w) => (wanted.has(w.id) ? { ...w, to_buy: wanted.get(w.id)! } : w)) : cellar.wines;
  return { ...cellar, bottles, wines };
}
