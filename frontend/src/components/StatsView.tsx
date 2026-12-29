import { useRef, useState } from "react";
import { api, type ApiError } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import { cellarStats } from "../lib/stats";
import type { Cellar, Wine } from "../types";
import { Message, wineSubtitle, wineTitle } from "./ui";

export function StatsView({
  cellar, canValue, onOpen, onChanged,
}: {
  cellar: Cellar;
  canValue: boolean;
  onOpen: (bottleId: number) => void;
  onChanged: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const stats = cellarStats(cellar);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [notFound, setNotFound] = useState<string[]>([]);
  const [error, setError] = useState("");
  const stopped = useRef(false);

  async function valueAll() {
    const todo = stats.toComplete;
    if (!confirm(t.valueAllAsk(todo.length))) return;
    stopped.current = false;
    setError("");
    setNotFound([]);
    for (const [done, wine] of todo.entries()) {
      if (stopped.current) break;
      setProgress({ done, total: todo.length });
      try {
        // A label that cannot be found is left for a human to cut out.
        if (!wine.label && wine.photo_ids.length) await api.cutLabel(wine.photo_ids.at(-1)!, null).catch(() => undefined);
        if (wine.value_low === null) await api.valueWine(wine.id);
      } catch (e) {
        // One obscure wine should not stop the others. Anything else should.
        if ((e as ApiError).status === 404) setNotFound((all) => [...all, `${wineTitle(wine)} ${wineSubtitle(wine)}`]);
        else {
          setError(errorText(t, e));
          break;
        }
      }
    }
    setProgress(null);
    await onChanged();
  }

  const row = (wine: Wine, right: string) => {
    const bottle = cellar.bottles.find((b) => b.wine_id === wine.id && !b.opened_at && !b.empty)!;
    return (
      <li key={wine.id}>
        <button className="suggestion" onClick={() => onOpen(bottle.id)}>
          <span className={`dot wine-${wine.colour}`} aria-label={t[wine.colour]} />
          <span className="suggestion-name">
            <strong>{wineTitle(wine)}</strong>
            <span>{wineSubtitle(wine)}</span>
          </span>
          <span className="suggestion-price">{right}</span>
        </button>
      </li>
    );
  };
  const known = stats.bottles - stats.unknown;

  return (
    <section>
      <p className="worth">
        {stats.priced ? (stats.low === stats.high ? euros(lang, Math.round(stats.low)) : t.range(euros(lang, Math.round(stats.low)), euros(lang, Math.round(stats.high)))) : t.worthUnknown}
      </p>
      <p className="hint">{t.worthBasis(stats.priced, stats.bottles)}</p>
      {canValue && stats.toComplete.length > 0 && !progress && (
        <>
          <button className="primary" onClick={valueAll}>{t.valueAll(stats.toComplete.length)}</button>
          <p className="hint">{t.completeHint}</p>
        </>
      )}
      {progress && (
        <div className="actions">
          <p role="status">{t.valuing(progress.done + 1, progress.total)}</p>
          <button onClick={() => (stopped.current = true)}>{t.stop}</button>
        </div>
      )}
      {!canValue && <p className="hint">{t.noValue}</p>}
      {error && <Message>{error}</Message>}
      {notFound.length > 0 && <p className="hint">{t.notFound}: {notFound.join(", ")}.</p>}

      {stats.finest.length > 0 && (
        <>
          <h2>{t.finest}</h2>
          <ol className="suggestions">{stats.finest.map((w) => row(w, euros(lang, Math.round(w.worth!))))}</ol>
        </>
      )}
      {stats.oldest.length > 0 && (
        <>
          <h2>{t.oldest}</h2>
          <ol className="suggestions">{stats.oldest.map((w) => row(w, String(w.vintage)))}</ol>
        </>
      )}
      {known > 0 && (
        <>
          <h2>{t.byColour}</h2>
          <div className="bars">
            {stats.colours.map(({ colour, bottles }) => (
              <div key={colour} className={`wine-${colour}`}>
                <span>{t[colour]}</span>
                <i><b style={{ width: `${(bottles / stats.colours[0].bottles) * 100}%` }} /></i>
                <span>{bottles}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {stats.urgent.bottles > 0 && <p className="message">{t.urgent(stats.urgent.bottles, euros(lang, Math.round(stats.urgent.worth)))}</p>}
      {stats.priced > 0 && <p className="hint">{t.worthCaveat}</p>}
    </section>
  );
}
