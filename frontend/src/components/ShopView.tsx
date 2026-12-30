import { useState } from "react";
import { api } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import { type Level, lastDrunk, type Stock, stockOf } from "../lib/stock";
import type { Cellar, Wine } from "../types";
import { Message, wineSubtitle, wineTitle } from "./ui";

const ALERTS: Level[] = ["last", "low", "single"];

/** What to buy again, and what will soon be missing. */
export function ShopView({ cellar, onOpen, onChanged }: { cellar: Cellar; onOpen: (bottleId: number) => void; onChanged: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const [error, setError] = useState("");
  const [shared, setShared] = useState(false);
  const stock = [...stockOf(cellar).values()];
  const name = (w: Wine) => [wineTitle(w), wineSubtitle(w)].filter(Boolean).join(", ");
  const byName = (a: Stock, b: Stock) => name(a.wine).localeCompare(name(b.wine));
  const list = stock
    .filter((s) => s.wine.to_buy)
    .sort((a, b) => (lastDrunk(cellar.bottles, b.wine.id) ?? "").localeCompare(lastDrunk(cellar.bottles, a.wine.id) ?? "") || byName(a, b));

  const want = (wine: Wine, wanted: boolean) => {
    setError("");
    api.setShopping(wine.id, wanted).then(onChanged, (e) => setError(errorText(t, e)));
  };
  const share = async () => {
    const text = list.map(({ wine }) => `- ${name(wine)}${wine.appellation && !name(wine).includes(wine.appellation) ? ` (${wine.appellation})` : ""}`).join("\n");
    try {
      if (navigator.share) await navigator.share({ title: t.shopping, text });
      else await navigator.clipboard.writeText(text);
      setShared(!navigator.share);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(t.errOther);
    }
  };

  const row = ({ wine, left, drunk }: Stock, action: { label: string; wanted: boolean } | null) => {
    const mine = cellar.bottles.filter((b) => b.wine_id === wine.id);
    const bottle = mine.find((b) => !b.opened_at && !b.empty) ?? mine.find((b) => !b.opened_at) ?? mine[0];
    const last = lastDrunk(cellar.bottles, wine.id);
    return (
      <li key={wine.id} className="shop-row">
        <button className="shop-wine" disabled={!bottle} onClick={() => onOpen(bottle.id)}>
          <span className={`dot wine-${wine.colour}`} aria-label={t[wine.colour]} />
          <span className="suggestion-name">
            <strong>{wineTitle(wine)}</strong>
            <span>{wineSubtitle(wine)}</span>
            <small>
              {[
                left ? t.leftCount(left) : t.noneLeft,
                drunk > 0 && last && t.drunkOn(drunk, new Date(`${last}Z`).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })),
                wine.worth !== null && euros(lang, Math.round(wine.worth)),
              ].filter(Boolean).join(", ")}
            </small>
          </span>
        </button>
        {action && <button onClick={() => want(wine, action.wanted)} aria-label={`${action.label}, ${name(wine)}`}>{action.label}</button>}
      </li>
    );
  };

  return (
    <section>
      {error && <Message>{error}</Message>}
      <h2>{t.shopping}</h2>
      {list.length ? (
        <>
          <p className="hint">{t.shoppingHint}</p>
          <ul className="suggestions">{list.map((s) => row(s, { label: t.bought, wanted: false }))}</ul>
          <button onClick={share}>{shared ? t.copied : t.shareList}</button>
        </>
      ) : (
        <p className="hint">{t.shoppingEmpty}</p>
      )}
      {ALERTS.map((level) => {
        const wines = stock.filter((s) => s.level === level).sort(byName);
        if (!wines.length) return null;
        const rows = <ul className="suggestions">{wines.map((s) => row(s, s.wine.to_buy ? null : { label: t.addToList, wanted: true }))}</ul>;
        // Most cellars hold many single bottles: worth knowing, not worth shouting.
        return level === "single" ? (
          <details key={level}><summary>{t.stock[level]} ({wines.length})</summary>{rows}</details>
        ) : (
          <div key={level}><h2>{t.stock[level]}</h2>{rows}</div>
        );
      })}
    </section>
  );
}
