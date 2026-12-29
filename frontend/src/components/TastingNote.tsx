import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import { AGES, ageIn } from "../lib/age";
import type { Age, Tasting, Wine } from "../types";
import { Choices } from "./ui";

/** Look, nose and palate, at the age of today first. Written when a wine is first opened, then kept. */
export function TastingNote({ wine, year, hasAi }: { wine: Wine; year: number; hasAi: boolean }) {
  const { t, lang } = useI18n();
  const today = ageIn(year, wine);
  const [age, setAge] = useState<Age>(today);
  const [note, setNote] = useState<Tasting | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  // A corrected wine gets a new note.
  const subject = [wine.producer, wine.name, wine.appellation, wine.region, wine.country, wine.vintage, wine.colour, wine.style, wine.peak_from, wine.peak_to, ...wine.grapes].join("|");
  useEffect(() => {
    let current = true;
    setBusy(true);
    setError("");
    setNote(null);
    api
      .tasting(wine.id, lang)
      .then((kept) => kept ?? (hasAi && current ? api.writeTasting(wine.id, lang) : null))
      .then(
        (found) => current && setNote(found),
        (e) => current && setError(errorText(t, e)),
      )
      .finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, [wine.id, lang, hasAi, subject, attempt]);
  useEffect(() => setAge(today), [today]);

  if (!note && !busy && !error) return null;
  const years: Record<Age, string> = { young: t.ageUntil(wine.peak_from - 1), mature: t.ageBetween(wine.peak_from, wine.peak_to), old: t.ageAfter(wine.peak_to) };
  return (
    <section className="tasting" aria-busy={busy}>
      <h3>{t.sommelier}</h3>
      {busy && <p className="hint" role="status">{t.tastingBusy}</p>}
      {error && <p className="hint">{error} <button className="quiet" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button></p>}
      {note && (
        <>
          <p>{note.summary}</p>
          <Choices label={t.ages} options={AGES.map((a) => ({ value: a, label: a === today ? `${t[`age_${a}`]}, ${t.now}` : t[`age_${a}`] }))} value={age} onChange={setAge} />
          <p className="hint">{years[age]}</p>
          <dl>
            <dt>{t.look}</dt><dd>{note[age].look}</dd>
            <dt>{t.nose}</dt><dd>{note[age].nose}</dd>
            <dt>{t.palate}</dt><dd>{note[age].palate}</dd>
          </dl>
          <h4>{t.withTime}</h4>
          <p>{note.ageing}</p>
          <h4>{t.serving(note.serve_low, note.serve_high)}</h4>
          <p>{note.service}</p>
          <p className="hint">{t.tastingCaveat}</p>
        </>
      )}
    </section>
  );
}
