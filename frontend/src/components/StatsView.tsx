import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import { cellarStats } from "../lib/stats";
import type { Cellar, Completion, Wine } from "../types";
import { Message, wineSubtitle, wineTitle } from "./ui";

const WATCH_MS = 4000;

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
  const [job, setJob] = useState<Completion | null>(null);
  const [error, setError] = useState("");
  const running = !!job?.running;

  // The server does the work: this page only watches, and can be closed.
  useEffect(() => {
    let current = true;
    const look = () =>
      api.completion().then(
        (next) => {
          if (!current) return;
          setJob(next);
          if (running) onChanged();
        },
        // Watching again later is enough.
        () => undefined,
      );
    look();
    const timer = running ? setInterval(look, WATCH_MS) : undefined;
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [running, onChanged]);

  const run = (action: () => Promise<Completion>) => {
    setError("");
    action().then(setJob, (e) => setError(errorText(t, e)));
  };
  const notFound = cellar.wines
    .filter((w) => job?.not_found.includes(w.id) && w.value_low === null)
    .map((w) => `${wineTitle(w)} ${wineSubtitle(w)}`);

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
      {canValue && stats.toComplete.length > 0 && !running && (
        <>
          <button className="primary" onClick={() => confirm(t.valueAllAsk(stats.toComplete.length)) && run(api.startCompletion)}>{t.valueAll(stats.toComplete.length)}</button>
          <p className="hint">{t.completeHint}</p>
        </>
      )}
      {job?.running && (
        <>
          <div className="actions">
            <p role="status">{t.valuing(Math.min(job.done + 1, job.total), job.total)}</p>
            <button onClick={() => run(api.stopCompletion)}>{t.stop}</button>
          </div>
          <p className="hint">{t.canLeave}</p>
        </>
      )}
      {job?.failed && !running && <Message>{t.completionFailed}</Message>}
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
