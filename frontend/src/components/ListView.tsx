import { useEffect, useMemo, useRef, useState } from "react";
import { euros, type Lang, useI18n } from "../i18n";
import { isUnknown, toRead } from "../lib/groups";
import { drunkOnce } from "../lib/drunk";
import { lookAlikes } from "../lib/duplicates";
import type { Bottle, Cellar, Wine } from "../types";
import type { Filters } from "../lib/facets";
import { ExploreView } from "./ExploreView";
import type { Readiness } from "../lib/prepare";
import { HandoffView } from "./HandoffView";
import { MapView } from "./MapView";
import { ShopView } from "./ShopView";
import { StatsView } from "./StatsView";
import { VerifyView } from "./VerifyView";
import { Choices, LifeLine, StatusTag, wineSubtitle, wineTitle } from "./ui";

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export type Shown = "inside" | "drunk" | "empty" | "stats" | "map" | "shop" | "claude" | "verify";

export function ListView({
  cellar, hasAi, canValue, shown, onShown, focus, onFocus, onOpen, onChanged, onLang, ready,
}: {
  cellar: Cellar;
  hasAi: boolean;
  canValue: boolean;
  shown: Shown;
  onShown: (shown: Shown) => void;
  /** The wine the map turns around. */
  focus: Wine | null;
  onFocus: (wine: Wine | null) => void;
  onOpen: (bottleId: number) => void;
  onChanged: () => Promise<void>;
  onLang: (lang: Lang) => void;
  ready: Readiness;
}) {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState("");
  // Shared, so that a choice made on one page is still there on the other.
  const [filters, setFilters] = useState<Filters>({});
  const [brief, setBrief] = useState(false);
  // Each page starts at its top, wherever the previous one was left.
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.scrollTo(0, 0);
  }, [shown]);
  const pairs = useMemo(() => lookAlikes(cellar.wines), [cellar.wines]);
  const toBuy = cellar.wines.filter((w) => w.to_buy).length;
  const waiting = toRead(cellar.bottles).length;
  const drunk = shown === "drunk";
  const listed = drunk ? drunkOnce(cellar.bottles) : cellar.bottles.filter((b) => !b.opened_at && shown === (b.empty ? "empty" : "inside"));

  const byWine = new Map<number, Bottle[]>();
  for (const b of listed)
    if (b.wine_id !== null) byWine.set(b.wine_id, [...(byWine.get(b.wine_id) ?? []), b]);
  const words = plain(search).split(/\s+/).filter(Boolean);
  const wines = cellar.wines
    .filter((w) => byWine.has(w.id))
    .filter((w) => {
      const text = plain([w.producer, w.name, w.appellation, w.region, w.country, w.vintage, t[w.colour], ...w.grapes].join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.drink_to - b.drink_to || a.id - b.id);

  const unknown = cellar.bottles.filter(isUnknown).length;
  return (
    <main className="page" ref={page}>
      <h1>{t.bottles}</h1>
      <Choices
        label={t.bottles}
        options={[
          { value: "inside", label: t.inCellar }, { value: "map", label: t.map }, { value: "stats", label: t.numbers },
          { value: "shop", label: toBuy ? `${t.shop} (${toBuy})` : t.shop },
          { value: "claude", label: waiting ? `${t.handoff} (${waiting})` : t.handoff },
          { value: "verify", label: pairs.length ? `${t.verify} (${pairs.length})` : t.verify },
          { value: "drunk", label: t.drunk }, { value: "empty", label: t.empties },
        ]}
        value={shown}
        onChange={onShown}
      />
      {shown === "stats" ? (
        <>
          <Choices
            label={t.numbers}
            options={[{ value: false as boolean, label: t.explore }, { value: true as boolean, label: t.brief }]}
            value={brief}
            onChange={setBrief}
          />
          {brief ? (
            <StatsView cellar={cellar} canValue={canValue} onOpen={onOpen} onChanged={onChanged} onGrape={(name) => {
              setFilters({ grape: name });
              onShown("map");
            }} />
          ) : (
            <ExploreView cellar={cellar} filters={filters} onFilters={setFilters} onMap={() => onShown("map")} onOpen={onOpen} />
          )}
        </>
      ) : shown === "map" ? (
        <MapView cellar={cellar} focus={focus} onFocus={onFocus} filters={filters} onFilters={setFilters} onOpen={onOpen} />
      ) : shown === "shop" ? (
        <ShopView cellar={cellar} onOpen={onOpen} onChanged={onChanged} />
      ) : shown === "claude" ? (
        <HandoffView cellar={cellar} onOpen={onOpen} onChanged={onChanged} />
      ) : shown === "verify" ? (
        <VerifyView cellar={cellar} pairs={pairs} hasAi={hasAi} onChanged={onChanged} />
      ) : (
        <>
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />
      {shown === "inside" && unknown > 0 && <p className="hint">{t.toIdentify(unknown)}. {t.toIdentifyHint}</p>}
      {wines.length === 0 && (
        <div className="empty">
          <p>{search || shown !== "inside" ? t.noResults : t.empty}</p>
          {!search && shown === "inside" && <p className="hint">{t.emptyHint}</p>}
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
                <span className="suggestion-price">{w.worth === null ? "" : euros(lang, Math.round(w.worth))}</span>
                <span className="suggestion-why">
                  <span>{t.bottleCount(bottles.length)}</span>
                  {shown === "inside" && <StatusTag status={w.status} />}
                </span>
                {shown === "inside" && <LifeLine years={w} status={w.status} year={cellar.year} />}
                {!drunk && loose > 0 && <span className="suggestion-place">{t.unplaced} ({loose})</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {cellar.bottles.length > 0 && <a className="button" href="/api/export.csv">{t.exportCsv}</a>}
        </>
      )}
      <Choices
        label={t.language}
        options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]}
        value={lang}
        onChange={onLang}
      />
      {ready !== null && <p className="hint" role="status">{ready === 0 ? t.readyOffline : ready === "partly" ? t.partlyOffline : t.preparing(ready)}</p>}
    </main>
  );
}
