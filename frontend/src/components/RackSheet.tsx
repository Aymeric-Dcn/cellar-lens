import { type FormEvent, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import { rackSize } from "../lib/rack";
import type { Cellar, Rack, RackIn } from "../types";
import { Field, Message, NumberField, Sheet } from "./ui";

/** A new rack stands to the right of the others, so the 3D view works without any setup. */
function nextRack(cellar: Cellar, name: string): RackIn {
  const base: RackIn = {
    name, rows: 6, cols: 6, staggered: false, slot_w_mm: 100, slot_h_mm: 100, marker_mm: 50,
    x: 0, y: 0, z: 0, rotation: 0,
  };
  if (!cellar.racks.length) return base;
  const edge = Math.max(...cellar.racks.map((r) => r.x + rackSize(r).width / 2000));
  return { ...base, x: Math.round((edge + 0.12 + rackSize(base).width / 2000) * 100) / 100 };
}

export function RackSheet({
  cellar, rack, onClose, onChanged, onPrint,
}: {
  cellar: Cellar;
  rack: Rack | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPrint: (rack: Rack) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<RackIn>(rack ?? nextRack(cellar, ""));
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
    run(() => (rack ? api.updateRack(rack.id, form) : api.createRack(form)));
  }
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
          {number("slot_h_mm", t.slotHeight, 60, 400, "any")}
        </div>
        <p className="hint">{t.slotHint}</p>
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
