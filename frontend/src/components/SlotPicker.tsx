import { type CSSProperties, type PointerEvent, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { isMissing } from "../lib/rack";
import type { Cellar, Slot } from "../types";
import { Choices } from "./ui";

export const sameSlot = (a: Slot, b: Slot) =>
  a.rack_id === b.rack_id && a.row === b.row && a.col === b.col;

export const toggleSlot = (all: Slot[], slot: Slot) =>
  all.some((s) => sameSlot(s, slot)) ? all.filter((s) => !sameSlot(s, slot)) : [...all, slot];

/** More racks than this and buttons would push the drawing off the screen. */
const MAX_BUTTONS = 4;

/** The rack from the front. Taken slots can only be chosen when a swap makes sense. */
export function SlotPicker({
  cellar, value, onToggle, onArea, allowTaken = false, allowUnidentified = false,
}: {
  cellar: Cellar;
  value: Slot[];
  onToggle: (slot: Slot) => void;
  /** Enables dragging a rectangle, and receives the bottles to identify inside it. */
  onArea?: (slots: Slot[]) => void;
  allowTaken?: boolean;
  /** Bottles without a wine can be chosen, to give them one. */
  allowUnidentified?: boolean;
}) {
  const { t } = useI18n();
  const [rackId, setRackId] = useState(value[0]?.rack_id ?? cellar.racks[0]?.id);
  const [dragging, setDragging] = useState(false);
  const [area, setArea] = useState<{ from: Slot; to: Slot } | null>(null);
  const rack = cellar.racks.find((r) => r.id === rackId);
  const taken = useMemo(() => {
    const colours = new Map(cellar.wines.map((w) => [w.id, w.colour]));
    return new Map(
      cellar.bottles
        .filter((b) => b.rack_id === rackId && !b.opened_at)
        .map((b) => [
          `${b.row}:${b.col}`,
          { colour: colours.get(b.wine_id ?? -1) ?? "unknown", capsule: b.look.capsule ?? b.look.glass, empty: b.empty },
        ]),
    );
  }, [cellar, rackId]);
  if (!rack) return null;

  const within = (row: number, col: number) =>
    !!area &&
    row >= Math.min(area.from.row, area.to.row) && row <= Math.max(area.from.row, area.to.row) &&
    col >= Math.min(area.from.col, area.to.col) && col <= Math.max(area.from.col, area.to.col);

  /** The pointer is captured by the first hole, so look up which one is under the finger. */
  const under = (e: PointerEvent): Slot | null => {
    const hole = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-row]");
    return hole ? { rack_id: rack.id, row: Number(hole.dataset.row), col: Number(hole.dataset.col) } : null;
  };
  const drag = {
    onPointerDown: (e: PointerEvent) => {
      const from = under(e);
      if (from) setArea({ from, to: from });
    },
    onPointerMove: (e: PointerEvent) => {
      const to = area && under(e);
      if (to && !sameSlot(to, area.to)) setArea({ ...area, to });
    },
    onPointerUp: () => {
      if (area)
        onArea?.(
          [...taken].flatMap(([key, { colour, empty }]) => {
            const [row, col] = key.split(":").map(Number);
            return colour === "unknown" && !empty && within(row, col) ? [{ rack_id: rack.id, row, col }] : [];
          }),
        );
      setArea(null);
    },
    onPointerCancel: () => setArea(null),
  };

  return (
    <div className="picker">
      {cellar.racks.length > MAX_BUTTONS ? (
        <select aria-label={t.racks} value={rackId} onChange={(e) => setRackId(Number(e.target.value))}>
          {cellar.racks.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      ) : (
        cellar.racks.length > 1 && (
          <Choices
            label={t.racks}
            options={cellar.racks.map((r) => ({ value: r.id, label: r.name }))}
            value={rackId}
            onChange={setRackId}
          />
        )
      )}
      {onArea && (
        <Choices
          label={t.pickHow}
          options={[{ value: false as boolean, label: t.pickOne }, { value: true as boolean, label: t.pickArea }]}
          value={dragging}
          onChange={setDragging}
        />
      )}
      <div
        className={["picker-rack", rack.cols > 7 && "small", dragging && "dragging"].filter(Boolean).join(" ")}
        {...(dragging ? drag : {})}
      >
        {Array.from({ length: rack.rows }, (_, row) => (
          <div key={row} className={rack.staggered && row % 2 ? "picker-row shifted" : "picker-row"}>
            {Array.from({ length: rack.cols }, (_, col) => {
              if (isMissing(rack, row, col)) return <span key={col} className="no-hole" />;
              const slot = { rack_id: rack.id, row, col };
              const card = rack.marker_slots?.some(([r, c]) => r === row && c === col);
              const here = taken.get(`${row}:${col}`);
              const unknown = here?.colour === "unknown";
              const style = unknown && here.capsule ? ({ "--wine": here.capsule } as CSSProperties) : undefined;
              const kind = here ? `wine-${here.colour}${here.empty ? " is-empty" : ""}` : card ? "card" : "";
              return (
                <button
                  key={col}
                  type="button"
                  data-row={row}
                  data-col={col}
                  style={style}
                  className={["hole", kind, within(row, col) && "in-area"].filter(Boolean).join(" ")}
                  aria-label={t.slotName(rack.name, row + 1, col + 1)}
                  aria-pressed={value.some((s) => sameSlot(s, slot))}
                  disabled={!dragging && ((!!card && !here) || (!!here && !allowTaken && !(allowUnidentified && unknown)))}
                  onClick={() => !dragging && onToggle(slot)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
