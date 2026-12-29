import { type FormEvent, type ReactNode, useState } from "react";
import { useI18n } from "../i18n";
import { COLOURS, type WineIn, type Years } from "../types";
import { Choices, Field, Message, NumberField } from "./ui";

export const emptyWine: WineIn = {
  producer: "", name: "", appellation: "", region: "", country: "", vintage: null,
  colour: "red", grapes: [], price: null, notes: "",
};

const YEARS = ["drink_from", "peak_from", "peak_to", "drink_to"] as const;

export function WineForm({
  initial, suggested, submit, onSubmit, busy, children,
}: {
  initial: WineIn;
  /** Shown when the user leaves the drinking window to us. */
  suggested: Years | null;
  submit: string;
  onSubmit: (wine: WineIn) => void;
  busy: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [wine, setWine] = useState(initial);
  const [grapes, setGrapes] = useState(initial.grapes.join(", "));
  const [manual, setManual] = useState<Years | null>(initial.window ?? null);
  const [badYears, setBadYears] = useState(false);
  const set = <K extends keyof WineIn>(key: K, value: WineIn[K]) => setWine((w) => ({ ...w, [key]: value }));
  const text = (key: "producer" | "name" | "appellation" | "region" | "country" | "town", label: string, required = false) => (
    <Field label={label}>
      <input value={wine[key] ?? ""} required={required} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const year = new Date().getFullYear();

  function save(event: FormEvent) {
    event.preventDefault();
    if (manual && YEARS.some((k, i) => i > 0 && manual[YEARS[i - 1]] > manual[k])) {
      setBadYears(true);
      return;
    }
    onSubmit({
      ...wine,
      name: wine.name.trim(),
      grapes: grapes.split(",").map((g) => g.trim()).filter(Boolean),
      window: manual,
      // The style follows the colour and appellation, which may just have changed.
      style: undefined,
    });
  }

  return (
    <form onSubmit={save} className="form">
      {text("producer", t.producer)}
      {text("name", t.wineName, true)}
      {text("appellation", t.appellation)}
      {text("town", t.town)}
      <div className="field">
        <span>{t.colour}</span>
        <Choices
          label={t.colour}
          options={COLOURS.map((c) => ({ value: c, label: t[c] }))}
          value={wine.colour}
          onChange={(c) => set("colour", c)}
        />
      </div>
      <div className="pair">
        <NumberField label={t.vintage} value={wine.vintage} min={1850} max={year} step={1} onChange={(v) => set("vintage", v)} />
        <NumberField label={t.price} value={wine.price} min={0} step="any" onChange={(v) => set("price", v)} />
      </div>
      <fieldset>
        <legend>{t.windowTitle}</legend>
        <Choices
          label={t.windowTitle}
          options={[{ value: "auto", label: t.windowAuto }, { value: "manual", label: t.windowManual }]}
          value={manual ? "manual" : "auto"}
          onChange={(mode) =>
            setManual(mode === "auto" ? null : (suggested ?? { drink_from: year, peak_from: year, peak_to: year + 3, drink_to: year + 5 }))
          }
        />
        {manual && (
          <div className="quad">
            {YEARS.map((key) => (
              <NumberField
                key={key}
                label={{ drink_from: t.drinkFrom, peak_from: t.peakFrom, peak_to: t.peakTo, drink_to: t.drinkTo }[key]}
                value={manual[key]}
                min={1850}
                max={2300}
                step={1}
                required
                onChange={(v) => {
                  setBadYears(false);
                  setManual({ ...manual, [key]: v ?? 0 });
                }}
              />
            ))}
          </div>
        )}
        {badYears && <Message>{t.errWindow}</Message>}
      </fieldset>
      <div className="pair">
        {text("region", t.region)}
        {text("country", t.country)}
      </div>
      <Field label={t.grapes}>
        <input value={grapes} onChange={(e) => setGrapes(e.target.value)} />
      </Field>
      <Field label={t.notes}>
        <textarea rows={2} value={wine.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      {children}
      <button className="primary" disabled={busy}>{submit}</button>
    </form>
  );
}
