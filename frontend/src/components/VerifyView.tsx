import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { type Dictionary, errorText, useI18n } from "../i18n";
import { type Checked, differences } from "../lib/duplicates";
import type { Cellar, Wine, WineIn } from "../types";
import { editable } from "./BottleSheet";
import { Message, wineSubtitle, wineTitle } from "./ui";

interface Verdict {
  same: boolean;
  reason: string;
}
/** Each comparison is paid for once, even when this page is opened again. */
const verdicts = new Map<string, Verdict | null>();

const photoOf = (wine: Wine) =>
  wine.label ? api.labelUrl(wine.label) : wine.photo_ids.length ? api.photoUrl(wine.photo_ids.at(-1)!) : null;

/** Wines entered twice, and entries that do not say what their label says. */
export function VerifyView({
  cellar, pairs, hasAi, onChanged,
}: {
  cellar: Cellar;
  pairs: [Wine, Wine][];
  hasAi: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <section>
      <h2>{t.pairsTitle}</h2>
      {pairs.length === 0 && <p className="hint">{t.pairsNone}</p>}
      {pairs.map(([a, b]) => (
        <Pair key={`${a.id}-${b.id}`} cellar={cellar} pair={[a, b]} hasAi={hasAi} onChanged={onChanged} />
      ))}
      {hasAi && <Reread cellar={cellar} onChanged={onChanged} />}
    </section>
  );
}

function Pair({
  cellar, pair, hasAi, onChanged,
}: {
  cellar: Cellar;
  pair: [Wine, Wine];
  hasAi: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [a, b] = pair;
  const key = pair.map((w) => `${w.id}:${w.photo_ids.join()}`).join("|");
  const [verdict, setVerdict] = useState<Verdict | null | undefined>(verdicts.get(key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const comparable = hasAi && a.photo_ids.length > 0 && b.photo_ids.length > 0;

  useEffect(() => {
    if (!comparable || verdicts.has(key)) return;
    verdicts.set(key, null);
    api.compareWines(a.id, b.id).then(
      (answer) => {
        verdicts.set(key, answer);
        setVerdict(answer);
      },
      // The photos are side by side: a human can still tell.
      () => {
        verdicts.delete(key);
        setVerdict(null);
      },
    );
  }, [comparable, key, a.id, b.id]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  }
  const full = (w: Wine) => [wineTitle(w), wineSubtitle(w)].filter(Boolean).join(", ");
  return (
    <article className="pair-check">
      {comparable && verdict === undefined && <p className="hint" role="status">{t.comparing}</p>}
      {verdict && (
        <p>
          <strong>{verdict.same ? t.verdictSame : t.verdictOther}.</strong> {verdict.reason}
        </p>
      )}
      <div className="twins">
        {pair.map((wine, i) => {
          const other = pair[1 - i];
          const photo = photoOf(wine);
          return (
            <div key={wine.id}>
              {photo ? <img src={photo} alt={t.labelPhoto} /> : <span className="no-photo">{t.noPhoto}</span>}
              <strong>{wineTitle(wine)}</strong>
              <span>{wineSubtitle(wine)}</span>
              <small>
                {t[wine.colour]}, {t.bottleCount(cellar.bottles.filter((x) => x.wine_id === wine.id && !x.opened_at).length)}
              </small>
              <button
                disabled={busy}
                onClick={() => confirm(t.mergeAsk(full(wine), full(other))) && run(() => api.mergeWines(wine.id, other.id))}
              >
                {t.keepThis}
              </button>
            </div>
          );
        })}
      </div>
      <button disabled={busy} onClick={() => run(() => api.tellApart(a.id, b.id))}>{t.different}</button>
      {error && <Message>{error}</Message>}
    </article>
  );
}

interface Finding {
  id: number;
  read: WineIn;
  fields: Checked[];
}

function Reread({ cellar, onChanged }: { cellar: Cellar; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const todo = cellar.wines.filter((w) => w.photo_ids.length);
  const [progress, setProgress] = useState<number | null>(null);
  const [good, setGood] = useState<number | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState("");
  const stopped = useRef(false);
  useEffect(() => () => void (stopped.current = true), []);
  if (!todo.length) return null;

  async function check() {
    stopped.current = false;
    setGood(0);
    setFindings([]);
    setFailed([]);
    setError("");
    for (const [i, wine] of todo.entries()) {
      if (stopped.current) break;
      setProgress(i);
      try {
        const { wine: read } = await api.rereadWine(wine.id);
        const fields = differences(wine, read as Wine);
        if (fields.length) setFindings((all) => [...all, { id: wine.id, read, fields }]);
        else setGood((n) => (n ?? 0) + 1);
      } catch {
        setFailed((all) => [...all, wineTitle(wine)]);
      }
    }
    setProgress(null);
  }
  const drop = (id: number) => setFindings((all) => all.filter((f) => f.id !== id));
  async function correct({ id, read, fields }: Finding) {
    const wine = cellar.wines.find((w) => w.id === id)!;
    const changes = Object.fromEntries(fields.map((f) => [f, read[f]]));
    try {
      await api.updateWine(id, { ...editable(wine), ...changes });
      drop(id);
      await onChanged();
    } catch (e) {
      setError(errorText(t, e));
    }
  }
  return (
    <>
      <h2>{t.rereadTitle}</h2>
      <p className="hint">{t.rereadHint}</p>
      {progress === null ? (
        <button className="primary" onClick={check}>{t.reread(todo.length)}</button>
      ) : (
        <div className="actions">
          <p role="status">{t.valuing(progress + 1, todo.length)}</p>
          <button onClick={() => (stopped.current = true)}>{t.stop}</button>
        </div>
      )}
      {error && <Message>{error}</Message>}
      {!!good && <p>{t.rereadGood(good)}</p>}
      {findings.map((finding) => {
        const wine = cellar.wines.find((w) => w.id === finding.id);
        if (!wine) return null;
        const photo = photoOf(wine);
        return (
          <article key={wine.id} className="pair-check finding">
            {photo && <img src={photo} alt={t.labelPhoto} />}
            <div>
              <strong>{wineTitle(wine)}</strong>
              <ul>
                {finding.fields.map((field) => (
                  <li key={field}>
                    {t[field]} : <del>{shown(t, field, wine[field])}</del> <ins>{shown(t, field, finding.read[field])}</ins>
                  </li>
                ))}
              </ul>
              <div className="actions">
                <button className="primary" onClick={() => correct(finding)}>{t.fix}</button>
                <button onClick={() => drop(wine.id)}>{t.keepMine}</button>
              </div>
            </div>
          </article>
        );
      })}
      {failed.length > 0 && <p className="hint">{t.rereadFailed} : {failed.join(", ")}.</p>}
    </>
  );
}

const shown = (t: Dictionary, field: Checked, value: Wine[Checked]) =>
  field === "colour" ? t[value as Wine["colour"]] : String(value ?? "") || t.nothing;
