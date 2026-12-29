import { useState } from "react";
import { euros, type Lang, useI18n } from "../i18n";
import { type Facet, type Filters, type Group, HELD, type Measure, measure, PRICES, UNKNOWN, YEARS_LEFT } from "../lib/facets";
import type { Cellar, Colour, Status } from "../types";

const FIRST = 12;

/** The name of a facet's value, in the language of the app. */
export function useLabel(cellar: Cellar) {
  const { t, lang } = useI18n();
  const band = (limits: number[], key: string, one: (n: number) => string, two: (a: number, b: number) => string, last: (n: number) => string) => {
    const [low, high] = [limits[Number(key)], limits[Number(key) + 1]];
    return high === undefined ? last(low) : high - 1 === low ? one(low) : two(low, high - 1);
  };
  return (facet: Facet, key: string): string => {
    if (facet === "place") return key === UNKNOWN ? t.unplaced : key || t.mainPlace;
    if (key === UNKNOWN) return facet === "vintage" || facet === "decade" ? t.noVintage : facet === "rack" ? t.unplaced : facet === "price" ? t.no_price : t.unknownValue;
    switch (facet) {
      case "area": return t.areas[key] ?? key;
      case "country": return key === "france" || key === "italy" ? t[key] : key;
      case "colour": return t[key as Colour];
      case "status": return t[key as Status];
      case "decade": return t.decade(key);
      case "rack": return cellar.racks.find((r) => String(r.id) === key)?.name ?? key;
      case "price": {
        const [low, high] = [PRICES[Number(key)], PRICES[Number(key) + 1]];
        return high === undefined ? t.priceOver(euros(lang, low)) : low ? t.range(euros(lang, low), euros(lang, high)) : t.priceUnder(euros(lang, high));
      }
      case "until": return key === "-1" ? t.untilPast : band(YEARS_LEFT, key, (n) => (n ? t.untilYears(n, n) : t.untilNow), t.untilYears, t.untilLater);
      case "stock": return band(HELD, key, (n) => t.bottleCount(n), (a, b) => t.range(String(a), t.bottleCount(b)), (n) => t.heldOver(n));
      default: return key;
    }
  };
}

export const amount = (lang: Lang, what: Measure, n: number) =>
  what === "value" || what === "average" ? euros(lang, Math.round(n)) : new Intl.NumberFormat(lang).format(n);

/** What was chosen so far. Each goes away with a tap. */
export function Chosen({ cellar, filters, onFilters }: { cellar: Cellar; filters: Filters; onFilters: (filters: Filters) => void }) {
  const { t } = useI18n();
  const label = useLabel(cellar);
  const active = Object.entries(filters).filter(([, key]) => key !== undefined) as [Facet, string][];
  if (!active.length) return null;
  return (
    <div className="chosen">
      {active.map(([facet, key]) => (
        <button key={facet} aria-label={t.removeFilter(label(facet, key))} onClick={() => onFilters({ ...filters, [facet]: undefined })}>
          <span><small>{t.facets[facet]}</small>{label(facet, key)}</span>
          <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" /></svg>
        </button>
      ))}
      {active.length > 1 && <button className="quiet" onClick={() => onFilters({})}>{t.clearFilters}</button>}
    </div>
  );
}

/** One bar per group. Choosing one narrows everything else down. */
export function FacetBars({ cellar, facet, groups, what, chosen, detail, onPick }: {
  cellar: Cellar;
  facet: Facet;
  groups: Group[];
  what: Measure;
  chosen: string | undefined;
  /** A line under each bar. */
  detail?: (group: Group) => string;
  onPick: (key: string) => void;
}) {
  const { t, lang } = useI18n();
  const label = useLabel(cellar);
  const [all, setAll] = useState(false);
  const sizes = groups.map((g) => measure(g.rows, what));
  const top = Math.max(...sizes, 1);
  const shown = all ? groups : groups.slice(0, FIRST);
  return (
    <div className={what === "value" || what === "average" ? "bars facet-bars money" : "bars facet-bars"}>
      {shown.map((group, i) => {
        const under = detail?.(group);
        return (
          <button key={group.key} className={facet === "colour" ? `bar wine-${group.key}` : "bar"} aria-pressed={chosen === group.key} onClick={() => onPick(group.key)}>
            <span>{label(facet, group.key)}</span>
            <i><b style={{ width: `${(sizes[i] / top) * 100}%` }} /></i>
            <span>{amount(lang, what, sizes[i])}</span>
            {under && <small>{under}</small>}
          </button>
        );
      })}
      {groups.length > FIRST && <button onClick={() => setAll(!all)}>{all ? t.showLess : t.showAll(groups.length)}</button>}
    </div>
  );
}
