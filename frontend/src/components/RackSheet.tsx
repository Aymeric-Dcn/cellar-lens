import { type FormEvent, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import { isMissing, rackSize, suggestMarkerSlots } from "../lib/rack";
import type { Cellar, Rack, RackIn } from "../types";
import { Choices, Field, Message, NumberField, Sheet } from "./ui";

/** A new rack stands to the right of the others, so the 3D view works without any setup. */
function nextRack(all: Cellar, name: string, place: string): RackIn {
  const cellar = { racks: all.racks.filter((r) => r.place === place) };
  const base: RackIn = {
    name, place, rows: 6, cols: 6, staggered: false, slot_w_mm: 100, slot_h_mm: 100, marker_mm: 50,
    x: 0, y: 0, z: 0, rotation: 0, material: "wood", missing: [], marker_slots: null,
  };
  if (!cellar.racks.length) return base;
  const edge = Math.max(...cellar.racks.map((r) => r.x + rackSize(r).width / 2000));
  return { ...base, x: Math.round((edge + 0.12 + rackSize(base).width / 2000) * 100) / 100 };
}

export function RackSheet({
  cellar, rack, place, onClose, onChanged, onPrint,
}: {
  cellar: Cellar;
  rack: Rack | null;
  /** The cellar on screen, where a new rack goes. */
  place: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPrint: (rack: Rack) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<RackIn>(rack ?? nextRack(cellar, "", place));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onChanged();
      onClose();
    } catch (e) {
      setError(errorText(t, e, "rack"));
      setBusy(false);
    }
  }
  function save(event: FormEvent) {
    event.preventDefault();
    // Shrinking the rack can leave niches and marker cards outside it.
    const inside = ([row, col]: [number, number]) => row < form.rows && col < form.cols;
    const missing = form.missing.filter(inside);
    const marker_slots = form.marker_slots?.every(inside) ? form.marker_slots : form.marker_slots && cards();
    const body = { ...form, missing, marker_slots };
    run(() => (rack ? api.updateRack(rack.id, body) : api.createRack(body)));
  }
  const cards = () => {
    const taken = new Set(
      cellar.bottles.filter((b) => rack && b.rack_id === rack.id && !b.opened_at).map((b) => `${b.row}:${b.col}`),
    );
    return suggestMarkerSlots(form, (row, col) => taken.has(`${row}:${col}`));
  };
  type Numeric = { [K in keyof RackIn]: RackIn[K] extends number ? K : never }[keyof RackIn];
  const number = (key: Numeric, label: string, min: number, max: number, step: number | "any" = 1) => (
    <NumberField
      label={label}
      value={Number.isNaN(form[key]) ? null : form[key]}
      min={min}
      max={max}
      step={step}
      required
      onChange={(v) => setForm({ ...form, [key]: v ?? Number.NaN })}
    />
  );

  return (
    <Sheet title={rack ? t.editRack : t.addRack} onClose={onClose} tall>
      <form className="form" onSubmit={save}>
        <Field label={t.name}>
          <input value={form.name} required maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t.placeName} hint={t.placeHint}>
          <input value={form.place} maxLength={60} onChange={(e) => setForm({ ...form, place: e.target.value.trimStart() })} />
        </Field>
        <Choices
          label={t.material}
          options={[{ value: "wood" as const, label: t.wood }, { value: "terracotta" as const, label: t.terracotta }, { value: "shelf" as const, label: t.shelf }, { value: "pile" as const, label: t.pile }, { value: "cabinet" as const, label: t.cabinet }]}
          value={form.material}
          onChange={(material) => setForm({ ...form, material, ...(material === "shelf" && form.slot_h_mm < 300 ? { slot_h_mm: 350 } : {}) })}
        />
        <div className="pair">
          {number("rows", t.rows, 1, 40)}
          {number("cols", t.columns, 1, 40)}
        </div>
        <label className="check">
          <input type="checkbox" checked={form.staggered} onChange={(e) => setForm({ ...form, staggered: e.target.checked })} />
          {t.staggered}
        </label>
        <div className="pair">
          {number("slot_w_mm", t.slotWidth, 60, 400, "any")}
          {number("slot_h_mm", t.slotHeight, 60, 800, "any")}
        </div>
        <p className="hint">{t.slotHint}</p>
        <details>
          <summary>{t.niches}</summary>
          <p className="hint">{t.nichesHint}</p>
          <div className="picker-rack small">
            {form.rows <= 40 && form.cols <= 40 && Array.from({ length: form.rows || 0 }, (_, row) => (
              <div key={row} className="picker-row">
                {Array.from({ length: form.cols || 0 }, (_, col) => {
                  const gone = isMissing(form, row, col);
                  return (
                    <button
                      key={col}
                      type="button"
                      className={gone ? "hole gone" : "hole"}
                      aria-pressed={gone}
                      aria-label={t.slotName(t.niches, row + 1, col + 1)}
                      onClick={() =>
                        setForm({
                          ...form,
                          missing: gone
                            ? form.missing.filter(([r, c]) => r !== row || c !== col)
                            : [...form.missing, [row, col]],
                        })
                      }
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </details>
        <details>
          <summary>{t.position}</summary>
          <div className="pair">
            {number("x", t.posX, -50, 50, "any")}
            {number("y", t.posY, 0, 10, "any")}
            {number("z", t.posZ, -50, 50, "any")}
            {number("rotation", t.angle, -360, 360, "any")}
          </div>
        </details>
        {number("marker_mm", t.markerSize, 20, 200, "any")}
        <div className="field">
          <span>{t.markerPlace}</span>
          <Choices
            label={t.markerPlace}
            options={[{ value: false as boolean, label: t.markerBeside }, { value: true as boolean, label: t.markerInside }]}
            value={!!form.marker_slots}
            onChange={(inside) => setForm({ ...form, marker_slots: inside ? cards() : null })}
          />
        </div>
        {error && <Message>{error}</Message>}
        <button className="primary" disabled={busy}>{t.save}</button>
        {rack && (
          <>
            <button type="button" onClick={() => onPrint(rack)}>{t.printMarkers}</button>
            <button type="button" className="danger" disabled={busy} onClick={() => confirm(t.deleteRackAsk) && run(() => api.deleteRack(rack.id))}>
              {t.deleteRack}
            </button>
          </>
        )}
      </form>
    </Sheet>
  );
}
