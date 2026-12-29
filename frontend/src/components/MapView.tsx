import { useEffect, useMemo, useRef, useState } from "react";
import { euros, useI18n } from "../i18n";
import { type Facet, type Filters, groupBy, keysOf, measure, nextFacet, type Row, rowsOf, sift, UNKNOWN, winesOf } from "../lib/facets";
import { kin, type Link, LINKS } from "../lib/kin";
import { type Country, MAP, originOf } from "../lib/origin";
import type { Cellar, Wine } from "../types";
import { Chosen, FacetBars, useLabel } from "./Facets";
import { Choices, wineSubtitle, wineTitle } from "./ui";
import { MOST_NAMES, type Spot, WineMap } from "./WineMap";
import { WineRows } from "./WineRows";

const LISTS: Facet[] = ["area", "appellation", "grape", "producer", "colour", "vintage"];

/** Where the wines come from. Any choice, on the map or in the lists, narrows the others down. */
export function MapView({
  cellar, focus, onFocus, filters, onFilters, onOpen,
}: {
  cellar: Cellar;
  /** The wine in hand: the map then shows what shares its place, its grapes or its maker. */
  focus: Wine | null;
  onFocus: (wine: Wine | null) => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onOpen: (bottleId: number) => void;
}) {
  const { t, lang } = useI18n();
  const label = useLabel(cellar);
  const { year } = cellar;
  const [link, setLink] = useState<Link>("area");
  const [list, setList] = useState<Facet>("area");
  const [chosenDots, setChosenDots] = useState<{ zone: string; by: "appellation" | "producer" } | null>(null);
  const origin = focus && originOf(focus);
  const [country, setCountry] = useState<Country>(origin?.country ?? "france");
  const rows = useMemo(() => rowsOf(cellar, "inside"), [cellar]);

  const start = useRef(onFilters);
  start.current = onFilters;
  useEffect(() => {
    if (!focus) return;
    start.current({});
    setCountry(originOf(focus)?.country ?? "france");
    setList("appellation");
  }, [focus]);

  const usable = (focus ? LINKS.map((l) => ({ link: l, wines: kin(cellar, focus, l) })) : []).filter((l) => l.wines.length > 0);
  const current = usable.find((l) => l.link === link) ?? usable[0];
  const near = new Set(current?.wines.map((w) => w.id));
  const base = focus ? rows.filter((r) => near.has(r.wine.id)) : rows;
  const home = (r: Row) => originOf(r.wine);

  const passing = sift(base, filters, year);
  // The rest of an area stays on the map when one of its appellations is chosen.
  const around = sift(base, filters, year, "area", "appellation");
  const countries = (["france", "italy"] as const).filter((c) => around.some((r) => home(r)?.country === c));
  // A filter set on the other page may only exist in the other country.
  const only = [...new Set(passing.flatMap((r) => home(r)?.country ?? []))];
  const wanted = (filters.area || filters.appellation) && only.length === 1 ? only[0] : country;
  const shown = countries.includes(wanted) ? wanted : (countries[0] ?? wanted);
  const areas = [...new Set(passing.flatMap((r) => (home(r)?.country === shown ? home(r)!.area : [])))];
  const zone = filters.area && MAP[shown].areas[filters.area] ? filters.area : filters.appellation !== undefined && areas.length === 1 ? areas[0] : null;

  // One appellation covers all of Champagne or Alsace: there, estates tell more.
  const inZone = around.filter((r) => home(r)?.country === shown && home(r)!.area === zone);
  const points = (at: "at" | "home") => new Set(inZone.map((r) => home(r)![at].join())).size;
  const usual = points("at") < 4 && points("home") > points("at") ? "producer" : "appellation";
  const dots = (zone && chosenDots?.zone === zone && chosenDots.by) || usual;

  const spots = new Map<string, Spot>();
  for (const row of dots === "producer" ? sift(base, filters, year, "area", "producer") : around) {
    const from = home(row);
    if (from?.country !== shown) continue;
    const place = keysOf(row, dots, year)[0];
    const spot = spots.get(`${from.area}|${place}`) ?? { place, name: dots === "producer" && place === UNKNOWN ? wineTitle(row.wine) : label(dots, place), area: from.area, at: dots === "producer" ? from.home : from.at, bottles: 0 };
    spots.set(`${from.area}|${place}`, { ...spot, bottles: spot.bottles + row.bottles });
  }

  const choose = (facet: Facet, key: string) => {
    const next = { ...filters, [facet]: filters[facet] === key ? undefined : key };
    onFilters(next);
    if (next[facet] !== undefined) setList(nextFacet(facet, next));
  };
  const back = () => {
    onFilters({ ...filters, area: undefined, appellation: undefined });
    setList("area");
  };

  // Choices are made in the lists below: bring the map back in front of the eyes.
  const top = useRef<HTMLElement>(null);
  const view = JSON.stringify([focus?.id, shown, filters]);
  const seen = useRef(view);
  useEffect(() => {
    if (seen.current !== view) top.current?.scrollIntoView({ block: "start" });
    seen.current = view;
  }, [view]);

  const here = (list: Row[]) => list.filter((r) => home(r)?.country === shown);
  const groups = (facet: Facet) => groupBy(here(sift(base, filters, year, facet)), facet, year, "bottles", facet === "vintage" ? "natural" : "most", (key) => label(facet, key));
  const lists = LISTS.filter((f) => f !== "area" || !zone).map((facet) => ({ facet, groups: groups(facet) })).filter((l) => l.groups.length > 0);
  const open = lists.find((l) => l.facet === list) ?? lists[0];
  const scope = here(passing);
  const wines = winesOf(scope).sort((a, b) => b.bottles - a.bottles || a.wine.id - b.wine.id);
  const count = new Map(wines.map((w) => [w.wine.id, w.bottles]));
  const narrowed = Object.values(filters).some((key) => key !== undefined);
  const worth = measure(scope, "value");
  const away = measure(passing.filter((r) => !home(r)), "bottles");

  return (
    <section ref={top} className="map-page">
      {focus && (
        <>
          <div className="around">
            <h2>{t.around([wineTitle(focus), wineSubtitle(focus)].filter(Boolean).join(", "))}</h2>
            <button className="quiet" onClick={() => onFocus(null)}>{t.leaveWine}</button>
          </div>
          {usable.length > 0 ? (
            <Choices
              label={t.closeTo}
              options={usable.map((l) => ({ value: l.link, label: `${t[`link_${l.link}`]} (${l.wines.length})` }))}
              value={current.link}
              onChange={(next) => {
                setLink(next);
                onFilters({});
              }}
            />
          ) : (
            <p className="hint">{t.nothingLinked}</p>
          )}
        </>
      )}
      {countries.length > 1 && (
        <Choices
          label={t.map}
          options={countries.map((c) => ({ value: c, label: t[c] }))}
          value={shown}
          onChange={(c) => {
            setCountry(c);
            back();
          }}
        />
      )}
      <Chosen cellar={cellar} filters={filters} onFilters={onFilters} />
      <WineMap
        country={shown}
        area={zone}
        place={filters[dots] ?? null}
        spots={[...spots.values()]}
        focus={origin?.country === shown ? origin.home : null}
        onArea={(name) => {
          onFilters({ ...filters, area: name, appellation: undefined });
          setList(nextFacet("area", { ...filters, area: name }));
        }}
        onPlace={(name) => choose(dots, name)}
        onBack={back}
      />
      {zone && inZone.length > 0 && (
        <Choices
          label={t.dots}
          options={[{ value: "appellation", label: t.byAppellation }, { value: "producer", label: t.byEstate }]}
          value={dots}
          onChange={(by) => setChosenDots({ zone, by: by as "appellation" | "producer" })}
        />
      )}
      {zone && [...spots.values()].filter((s) => s.area === zone).length > MOST_NAMES && <p className="hint">{t.crowded}</p>}
      {open && (
        <>
          <Choices
            label={t.sortBy}
            options={lists.map((l) => ({ value: l.facet, label: `${t.facets[l.facet]} (${l.groups.length})` }))}
            value={open.facet}
            onChange={setList}
          />
          <FacetBars key={open.facet} cellar={cellar} facet={open.facet} groups={open.groups} what="bottles" chosen={filters[open.facet]} onPick={(key) => choose(open.facet, key)} />
        </>
      )}
      {/* Without a choice this would be the whole cellar over again. */}
      {wines.length > 0 && (narrowed || focus) && (
        <>
          <h2>{t.wineCount(wines.length)}</h2>
          <p className="hint">{[t.bottleCount(measure(scope, "bottles")), worth > 0 && euros(lang, Math.round(worth))].filter(Boolean).join(", ")}</p>
          <WineRows cellar={cellar} wines={wines.map((w) => w.wine)} right={(w) => t.bottleCount(count.get(w.id)!)} onOpen={onOpen} />
        </>
      )}
      {away > 0 && <p className="hint">{t.offMap(away)}</p>}
      <p className="hint credit">{t.mapCredit}</p>
    </section>
  );
}
