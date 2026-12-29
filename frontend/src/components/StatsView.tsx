import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import { cellarStats } from "../lib/stats";
import { insights } from "../lib/insights";
import type { Cellar, Completion, Wine } from "../types";
import { Columns } from "./Columns";
import { Message, wineSubtitle, wineTitle } from "./ui";
import { WineRows } from "./WineRows";

const WATCH_MS = 4000;

export function StatsView({
  cellar, canValue, onOpen, onChanged, onGrape,
}: {
  cellar: Cellar;
  canValue: boolean;
  onOpen: (bottleId: number) => void;
  onChanged: () => Promise<void>;
  /** Shows a grape on the map. */
  onGrape: (grape: string) => void;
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

  const known = stats.bottles - stats.unknown;
  const facts = useMemo(() => insights(cellar), [cellar]);
  const name = (w: Wine) => [wineTitle(w), wineSubtitle(w)].filter(Boolean).join(", ");
  const number = (n: number, digits = 0) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
  const souvenir = cellar.wines
    .filter((w) => cellar.bottles.some((b) => b.wine_id === w.id && b.empty && !b.opened_at))
    .sort((a, b) => (b.worth ?? 0) - (a.worth ?? 0))[0];
  const oddities = [
    facts.bestYear && t.factYear(facts.bestYear.label, facts.bestYear.value),
    facts.farthest && t.factFar(facts.farthest.a, facts.farthest.b, number(facts.farthest.km)),
    facts.topShare !== null && stats.priced >= 10 && t.factTop(Math.round(facts.topShare * 100)),
    facts.all >= 10 && t.factGlasses(number(facts.litres), number(facts.all * 6)),
    facts.all >= 52 && t.factPace(number(facts.all / 52, 1)),
    facts.all >= 10 && t.factLength(number(facts.metres)),
    facts.most && facts.mostCount > 1 && t.factMost(name(facts.most), facts.mostCount),
    facts.keeper && t.factKeeper(name(facts.keeper), facts.keeper.drink_to),
    facts.oldest && t.factOldest(name(facts.oldest), cellar.year - facts.oldest.vintage!),
    facts.rare.length > 0 && t.factRare(facts.rare.slice(0, 6).join(", ")),
    souvenir && stats.empty > 1 && t.factSouvenirs(stats.empty, name(souvenir)),
  ].filter((f): f is string => !!f);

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

      {known > 0 && (
        <>
          <dl className="tiles">
            <div><dt>{t.inCellar}</dt><dd>{t.bottleCount(facts.all)}</dd></div>
            <div><dt>{t.differentWines}</dt><dd>{facts.wines}</dd></div>
            {facts.average !== null && <div><dt>{t.averagePrice}</dt><dd>{euros(lang, Math.round(facts.average))}</dd></div>}
            <div><dt>{t.grapeCount}</dt><dd>{facts.grapes.length}</dd></div>
          </dl>
          {stats.urgent.bottles > 0 && <p className="message">{t.urgent(stats.urgent.bottles, euros(lang, Math.round(stats.urgent.worth)))}</p>}

          <h2>{t.oddities}</h2>
          <ul className="oddities">{oddities.map((fact) => <li key={fact}>{fact}</li>)}</ul>

          {facts.bestYear && (
            <>
              <h2>{t.byPeak}</h2>
              <p className="hint">{t.byPeakHint}</p>
              <Columns data={facts.byPeak} unit={t.bottleCount} every={3} best={facts.bestYear.label} />
            </>
          )}

          <h2>{t.byGrape}</h2>
          <p className="hint">{t.byGrapeHint}</p>
          <div className="bars">
            {facts.grapes.slice(0, 10).map((g) => (
              <button key={g.name} className="bar" onClick={() => onGrape(g.name)}>
                <span>{g.name}</span>
                <i><b style={{ width: `${(g.bottles / facts.grapes[0].bottles) * 100}%` }} /></i>
                <span>{number(g.bottles)}</span>
              </button>
            ))}
          </div>

          <h2>{t.byColour}</h2>
          <div className="bars">
            {stats.colours.map(({ colour, bottles }) => (
              <div key={colour} className={`bar wine-${colour}`}>
                <span>{t[colour]}</span>
                <i><b style={{ width: `${(bottles / stats.colours[0].bottles) * 100}%` }} /></i>
                <span>{bottles}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {stats.priced > 0 && (
        <>
          <h2>{t.byPrice}</h2>
          <p className="hint">{t.byPriceHint}</p>
          <Columns data={facts.byPrice} unit={t.bottleCount} />
        </>
      )}
      {stats.finest.length > 0 && (
        <>
          <h2>{t.finest}</h2>
          <WineRows cellar={cellar} wines={stats.finest} right={(w) => euros(lang, Math.round(w.worth!))} onOpen={onOpen} />
        </>
      )}
      {facts.byVintage.length > 1 && (
        <>
          <h2>{t.byVintage}</h2>
          <Columns data={facts.byVintage} unit={t.bottleCount} every={Math.ceil(facts.byVintage.length / 6)} />
        </>
      )}
      {stats.oldest.length > 0 && (
        <>
          <h2>{t.oldest}</h2>
          <WineRows cellar={cellar} wines={stats.oldest} right={(w) => String(w.vintage)} onOpen={onOpen} />
        </>
      )}
      {facts.producers.length > 1 && (
        <>
          <h2>{t.byProducer}</h2>
          <div className="bars">
            {facts.producers.slice(0, 8).map((p) => (
              <div key={p.name} className="bar">
                <span>{p.name}</span>
                <i><b style={{ width: `${(p.bottles / facts.producers[0].bottles) * 100}%` }} /></i>
                <span>{p.bottles}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {stats.priced > 0 && <p className="hint">{t.worthCaveat}</p>}
    </section>
  );
}
