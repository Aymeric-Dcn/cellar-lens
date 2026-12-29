import { useState } from "react";
import { euros, useI18n } from "../i18n";
import type { Bottle, Cellar } from "../types";
import { Choices, LifeLine, StatusTag, wineSubtitle, wineTitle } from "./ui";

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function ListView({ cellar, onOpen }: { cellar: Cellar; onOpen: (bottleId: number) => void }) {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState("");
  const [drunk, setDrunk] = useState(false);

  const byWine = new Map<number, Bottle[]>();
  for (const b of cellar.bottles)
    if (b.wine_id !== null && !!b.opened_at === drunk) byWine.set(b.wine_id, [...(byWine.get(b.wine_id) ?? []), b]);
  const words = plain(search).split(/\s+/).filter(Boolean);
  const wines = cellar.wines
    .filter((w) => byWine.has(w.id))
    .filter((w) => {
      const text = plain([w.producer, w.name, w.appellation, w.region, w.country, w.vintage, t[w.colour], ...w.grapes].join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.drink_to - b.drink_to || a.id - b.id);

  const unknown = cellar.bottles.filter((b) => b.wine_id === null && !b.opened_at).length;
  return (
    <main className="page">
      <h1>{t.bottles}</h1>
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />
      <Choices
        label={t.bottles}
        options={[{ value: false as boolean, label: t.inCellar }, { value: true as boolean, label: t.drunk }]}
        value={drunk}
        onChange={setDrunk}
      />
      {!drunk && unknown > 0 && <p className="hint">{t.toIdentify(unknown)}. {t.toIdentifyHint}</p>}
      {wines.length === 0 && (
        <div className="empty">
          <p>{search || drunk ? t.noResults : t.empty}</p>
          {!search && !drunk && <p className="hint">{t.emptyHint}</p>}
        </div>
      )}
      <ul className="suggestions">
        {wines.map((w) => {
          const bottles = byWine.get(w.id)!;
          const loose = bottles.filter((b) => b.rack_id === null).length;
          return (
            <li key={w.id}>
              <button className="suggestion" onClick={() => onOpen((bottles.find((b) => b.rack_id !== null) ?? bottles[0]).id)}>
                <span className={`dot wine-${w.colour}`} aria-label={t[w.colour]} />
                <span className="suggestion-name">
                  <strong>{wineTitle(w)}</strong>
                  <span>{wineSubtitle(w)}</span>
                </span>
                <span className="suggestion-price">{w.price === null ? "" : euros(lang, w.price)}</span>
                <span className="suggestion-why">
                  <span>{t.bottleCount(bottles.length)}</span>
                  {!drunk && <StatusTag status={w.status} />}
                </span>
                {!drunk && <LifeLine years={w} status={w.status} year={cellar.year} />}
                {!drunk && loose > 0 && <span className="suggestion-place">{t.unplaced} ({loose})</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {cellar.bottles.length > 0 && <a className="button" href="/api/export.csv">{t.exportCsv}</a>}
    </main>
  );
}
