import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { isMissing } from "../lib/rack";
import type { Cellar, Slot } from "../types";
import { Choices } from "./ui";

export const sameSlot = (a: Slot, b: Slot) =>
  a.rack_id === b.rack_id && a.row === b.row && a.col === b.col;

/** The rack from the front. Taken slots can only be chosen when a swap makes sense. */
export function SlotPicker({
  cellar, value, onToggle, allowTaken = false, allowUnidentified = false,
}: {
  cellar: Cellar;
  value: Slot[];
  onToggle: (slot: Slot) => void;
  allowTaken?: boolean;
  /** Bottles without a wine can be chosen, to give them one. */
  allowUnidentified?: boolean;
}) {
  const { t } = useI18n();
  const [rackId, setRackId] = useState(value[0]?.rack_id ?? cellar.racks[0]?.id);
  const rack = cellar.racks.find((r) => r.id === rackId);
  const taken = useMemo(() => {
    const colours = new Map(cellar.wines.map((w) => [w.id, w.colour]));
    return new Map(
      cellar.bottles
        .filter((b) => b.rack_id === rackId && !b.opened_at)
        .map((b) => [`${b.row}:${b.col}`, colours.get(b.wine_id ?? -1) ?? "unknown"]),
    );
  }, [cellar, rackId]);
  if (!rack) return null;
  return (
    <div className="picker">
      {cellar.racks.length > 1 && (
        <Choices
          label={t.racks}
          options={cellar.racks.map((r) => ({ value: r.id, label: r.name }))}
          value={rackId}
          onChange={setRackId}
        />
      )}
      <div className={rack.cols > 7 ? "picker-rack small" : "picker-rack"}>
        {Array.from({ length: rack.rows }, (_, row) => (
          <div key={row} className={rack.staggered && row % 2 ? "picker-row shifted" : "picker-row"}>
            {Array.from({ length: rack.cols }, (_, col) => {
              const slot = { rack_id: rack.id, row, col };
              if (isMissing(rack, row, col)) return <span key={col} className="no-hole" />;
              const card = rack.marker_slots?.some(([r, c]) => r === row && c === col);
              const colour = taken.get(`${row}:${col}`);
              return (
                <button
                  key={col}
                  type="button"
                  className={colour ? `hole wine-${colour}` : card ? "hole card" : "hole"}
                  aria-label={t.slotName(rack.name, row + 1, col + 1)}
                  aria-pressed={value.some((s) => sameSlot(s, slot))}
                  disabled={(!!card && !colour) || (!!colour && !allowTaken && !(allowUnidentified && colour === "unknown"))}
                  onClick={() => onToggle(slot)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
