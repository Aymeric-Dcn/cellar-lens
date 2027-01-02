import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Wine } from "../types";
import { applied, type Change, localId, type Waiting } from "./changes";

const bottle = (id: number, wine_id: number | null, col: number | null, more: Partial<Bottle> = {}): Bottle => ({
  id, wine_id, rack_id: col === null ? null : 1, row: col === null ? null : 0, col, added_at: "2026-01-01", opened_at: null, rating: null, tasting_note: "", look: {}, flipped: false, empty: false, photo_ids: [], ...more,
});
const cellar = (...bottles: Bottle[]) => ({ bottles, wines: [{ id: 7, to_buy: false }] as Wine[] }) as Cellar;
const queue = (...changes: Change[]): Waiting[] => changes.map((change, i) => ({ n: i + 1, key: `k${i + 1}`, at: "2026-12-31T20:00:00.000Z", change }));
const slot = (col: number) => ({ rack_id: 1, row: 0, col });
const open = (id: number, keep = false): Change => ({ kind: "open", id, rating: 4, note: "Miel", keep });
const at = (c: Cellar, col: number) => c.bottles.filter((b) => b.col === col && !b.opened_at);

describe("applied", () => {
  it("leaves the cellar alone when nothing waits, or when it was refused", () => {
    const before = cellar(bottle(1, 7, 0));
    expect(applied(before, [])).toBe(before);
    expect(applied(before, [{ ...queue(open(1))[0], refused: 409 }])).toBe(before);
  });

  it("opens a bottle, lists the wine to buy, and never touches the original", () => {
    const before = cellar(bottle(1, 7, 0));
    const after = applied(before, queue(open(1)));
    expect(after.bottles[0]).toMatchObject({ opened_at: "2026-12-31T20:00:00.000", rating: 4, tasting_note: "Miel" });
    expect(after.wines[0].to_buy).toBe(true);
    expect(before.bottles[0].opened_at).toBeNull();
  });

  it("keeps the empty bottle in its slot, and takes it back when undone", () => {
    const before = cellar(bottle(1, 7, 0));
    expect(at(applied(before, queue(open(1, true))), 0)).toMatchObject([{ empty: true, wine_id: 7 }]);
    expect(at(applied(before, queue(open(1, true), { kind: "restore", id: 1 })), 0)).toMatchObject([{ id: 1, empty: false }]);
  });

  it("swaps two bottles", () => {
    const after = applied(cellar(bottle(1, 7, 0), bottle(2, 7, 1)), queue({ kind: "move", id: 1, slot: slot(1) }));
    expect(after.bottles.map((b) => b.col)).toEqual([1, 0]);
  });

  it("puts a photo on the bottles already there, and creates the others", () => {
    const after = applied(cellar(bottle(1, null, 0)), queue({ kind: "reading", slots: [slot(0), slot(3)], unplaced: 1, photos: [] }));
    expect(after.bottles.map((b) => [b.id, b.col, b.reading_id])).toEqual([
      [1, 0, "local-k1"], [localId(1, 1), 3, "local-k1"], [localId(1, 2), null, "local-k1"],
    ]);
  });

  it("follows changes one after the other", () => {
    const after = applied(
      cellar(bottle(1, 7, 0), bottle(2, null, 1)),
      queue(open(1), { kind: "add", wine_id: 7, slots: [slot(0), slot(1)], unplaced: 0 }, { kind: "shop", id: 7, wanted: false }),
    );
    expect(at(after, 0)[0].wine_id).toBe(7);
    expect(after.bottles[1]).toMatchObject({ id: 2, wine_id: 7 });
    expect(after.wines[0].to_buy).toBe(false);
  });
});
