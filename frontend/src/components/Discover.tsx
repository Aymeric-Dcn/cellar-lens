import { useEffect, useState } from "react";
import { api, type ApiError } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import type { Discovery, Wine } from "../types";
import { Message } from "./ui";

/** Wines to buy next. A search costs money, so it waits to be asked for, and its answer is kept. */
export function Discover({ wine, canSearch }: { wine: Wine; canSearch: boolean }) {
  const { t, lang } = useI18n();
  const [found, setFound] = useState<Discovery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api.discovery(wine.id).then((last) => current && setFound(last), () => undefined);
    return () => {
      current = false;
    };
  }, [wine.id]);

  async function search() {
    setBusy(true);
    setError("");
    try {
      setFound(await api.discover(wine.id));
    } catch (e) {
      setError((e as ApiError).status === 404 ? t.nothingNew : errorText(t, e));
    }
    setBusy(false);
  }

  if (!found && !canSearch) return null;
  return (
    <>
      <h3>{t.discover}</h3>
      {found && (
        <ul className="suggestions">
          {found.finds.map((w) => (
            <li key={`${w.producer} ${w.name}`} className="find">
              <span className={`dot wine-${w.colour}`} role="img" aria-label={t[w.colour]} />
              <div>
                <small>{t[`find_${w.kind}`]}</small>
                <strong>{w.producer || w.name}</strong>
                <span>{[...new Set([w.producer && w.name, w.appellation].filter(Boolean))].join(", ")}</span>
                <p>{lang === "fr" ? w.why_fr : w.why_en}</p>
                <a className="source" href={w.source.url} target="_blank" rel="noreferrer">{w.source.title}</a>
              </div>
              {w.low !== null && w.high !== null && (
                <b>{w.low === w.high ? euros(lang, w.low) : `${euros(lang, Math.round(w.low))} – ${euros(lang, Math.round(w.high))}`}</b>
              )}
            </li>
          ))}
        </ul>
      )}
      {!found && !busy && <p className="hint">{t.discoverHint}</p>}
      {busy && <p className="hint" role="status">{t.discovering}</p>}
      {error && <Message>{error}</Message>}
      {canSearch && <button disabled={busy} onClick={search}>{found ? t.discoverMore : t.discoverStart}</button>}
    </>
  );
}
