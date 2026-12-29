import { useMemo, useState } from "react";
import { euros, useI18n } from "../i18n";
import { type Facet, FACETS, type Filters, groupBy, type Measure, measure, MEASURES, nextFacet, type Order, type Pool, rowsOf, sift, winesOf } from "../lib/facets";
import type { Cellar, Wine } from "../types";
import { amount, Chosen, FacetBars, useLabel } from "./Facets";
import { Choices, Field, wineSubtitle, wineTitle } from "./ui";
import { WineRows } from "./WineRows";

const SORTS = ["bottles", "dearest", "cheapest", "oldest", "youngest", "soonest", "name"] as const;
type Sort = (typeof SORTS)[number];
const FIRST = 15;

const compare: Record<Sort, (a: { wine: Wine; bottles: number }, b: { wine: Wine; bottles: number }) => number> = {
  bottles: (a, b) => b.bottles - a.bottles,
  dearest: (a, b) => (b.wine.worth ?? -1) - (a.wine.worth ?? -1),
  cheapest: (a, b) => (a.wine.worth ?? Infinity) - (b.wine.worth ?? Infinity) || 0,
  oldest: (a, b) => (a.wine.vintage ?? 9999) - (b.wine.vintage ?? 9999),
  youngest: (a, b) => (b.wine.vintage ?? 0) - (a.wine.vintage ?? 0),
  soonest: (a, b) => a.wine.drink_to - b.wine.drink_to,
  name: () => 0,
};

/** Sort the cellar by anything, cross it with anything else, and count what you like. */
export function ExploreView({ cellar, filters, onFilters, onMap, onOpen }: {
  cellar: Cellar;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onMap: () => void;
  onOpen: (bottleId: number) => void;
}) {
  const { t, lang } = useI18n();
  const label = useLabel(cellar);
  const [pool, setPool] = useState<Pool>("inside");
  const [facet, setFacet] = useState<Facet>("area");
  const [cross, setCross] = useState<Facet | "">("colour");
  const [what, setWhat] = useState<Measure>("bottles");
  const [order, setOrder] = useState<Order>("most");
  const [sort, setSort] = useState<Sort>("bottles");
  const [all, setAll] = useState(false);
  const { year } = cellar;
  const rows = useMemo(() => rowsOf(cellar, pool), [cellar, pool]);
  const kept = sift(rows, filters, year);
  const groups = groupBy(sift(rows, filters, year, facet), facet, year, what, order, (key) => label(facet, key));
  const crossed = cross && cross !== facet ? cross : null;
  const wines = winesOf(kept).sort((a, b) => compare[sort](a, b) || wineTitle(a.wine).localeCompare(wineTitle(b.wine)) || wineSubtitle(a.wine).localeCompare(wineSubtitle(b.wine)));
  const count = new Map(wines.map((w) => [w.wine.id, w.bottles]));
  const right = (w: Wine) => {
    if (sort === "dearest" || sort === "cheapest") return w.worth === null ? "" : euros(lang, Math.round(w.worth));
    if (sort === "soonest") return t.before(w.drink_to);
    return t.bottleCount(count.get(w.id)!);
  };
  const facetOptions = FACETS.map((f) => <option key={f} value={f}>{t.facets[f]}</option>);

  return (
    <section className="explore">
      <Choices
        label={t.which}
        options={[{ value: "inside", label: t.inCellar }, { value: "drunk", label: t.drunk }, { value: "empty", label: t.empties }]}
        value={pool}
        onChange={(next) => setPool(next as Pool)}
      />
      <div className="controls">
        <Field label={t.sortBy}><select value={facet} onChange={(e) => setFacet(e.target.value as Facet)}>{facetOptions}</select></Field>
        <Field label={t.crossWith}>
          <select value={cross} onChange={(e) => setCross(e.target.value as Facet | "")}><option value="">{t.noCross}</option>{facetOptions}</select>
        </Field>
        <Field label={t.count}><select value={what} onChange={(e) => setWhat(e.target.value as Measure)}>{MEASURES.map((m) => <option key={m} value={m}>{t.measures[m]}</option>)}</select></Field>
        <Field label={t.order}>
          <select value={order} onChange={(e) => setOrder(e.target.value as Order)}>
            <option value="most">{t.orderMost}</option><option value="least">{t.orderLeast}</option><option value="natural">{t.orderNatural}</option>
          </select>
        </Field>
      </div>
      <details>
        <summary>{t.filters}</summary>
        <div className="controls">
          {FACETS.map((f) => {
            const options = groupBy(sift(rows, filters, year, f), f, year, "bottles", "natural", (key) => label(f, key));
            return (
              <Field key={f} label={t.facets[f]}>
                {/* The prefix keeps the main cellar, whose key is empty, apart from no choice. */}
                <select value={filters[f] === undefined ? "" : `=${filters[f]}`} onChange={(e) => onFilters({ ...filters, [f]: e.target.value ? e.target.value.slice(1) : undefined })}>
                  <option value="">{t.anyValue}</option>
                  {options.map((g) => <option key={g.key} value={`=${g.key}`}>{`${label(f, g.key)} (${measure(g.rows, "bottles")})`}</option>)}
                </select>
              </Field>
            );
          })}
        </div>
      </details>
      <Chosen cellar={cellar} filters={filters} onFilters={onFilters} />
      <dl className="tiles">
        {MEASURES.map((m) => <div key={m}><dt>{t.measures[m]}</dt><dd>{amount(lang, m, measure(kept, m))}</dd></div>)}
      </dl>
      {groups.length ? (
        <>
          <h2>{t.facets[facet]}</h2>
          <FacetBars
            key={facet}
            cellar={cellar}
            facet={facet}
            groups={groups}
            what={what}
            chosen={filters[facet]}
            detail={crossed ? (group) => {
              const parts = groupBy(group.rows, crossed, year, what, "most", (key) => label(crossed, key));
              const more = parts.length - 4;
              return parts.slice(0, 4).map((p) => `${label(crossed, p.key)} ${amount(lang, what, measure(p.rows, what))}`).join(", ") + (more > 0 ? `, +${more}` : "");
            } : undefined}
            onPick={(key) => {
              if (filters[facet] === key) return onFilters({ ...filters, [facet]: undefined });
              const next = { ...filters, [facet]: key };
              onFilters(next);
              setFacet(nextFacet(facet, next));
            }}
          />
          {(facet === "grape" || crossed === "grape") && <p className="hint">{t.blendHint}</p>}
          <button onClick={onMap}>{t.seeOnMap}</button>
          <h2>{t.wineCount(wines.length)}</h2>
          <Field label={t.order}>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map((s) => <option key={s} value={s}>{t.sorts[s]}</option>)}</select>
          </Field>
          <WineRows cellar={cellar} wines={wines.slice(0, all ? undefined : FIRST).map((w) => w.wine)} right={right} onOpen={onOpen} />
          {wines.length > FIRST && <button onClick={() => setAll(!all)}>{all ? t.showLess : t.showAll(wines.length)}</button>}
        </>
      ) : (
        <p className="hint">{t.noResults}</p>
      )}
    </section>
  );
}
