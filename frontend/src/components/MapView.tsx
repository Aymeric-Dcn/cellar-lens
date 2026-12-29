import { useEffect, useMemo, useRef, useState } from "react";
import { euros, useI18n } from "../i18n";
import { grapesOf } from "../lib/grapes";
import { insights } from "../lib/insights";
import { fullBottles, kin, type Link, LINKS } from "../lib/kin";
import { type Country, originOf } from "../lib/origin";
import type { Cellar, Wine } from "../types";
import { Choices, Field, wineSubtitle, wineTitle } from "./ui";
import { type Spot, WineMap } from "./WineMap";
import { WineRows } from "./WineRows";

/** Where the wines come from. With a wine in hand, what shares its place, its grapes or its maker. */
export function MapView({
  cellar, focus, onFocus, grape, onGrape, onOpen,
}: {
  cellar: Cellar;
  focus: Wine | null;
  onFocus: (wine: Wine | null) => void;
  grape: string | null;
  onGrape: (grape: string | null) => void;
  onOpen: (bottleId: number) => void;
}) {
  const { t, lang } = useI18n();
  const [link, setLink] = useState<Link>("area");
  const [area, setArea] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const origin = focus && originOf(focus);
  const [country, setCountry] = useState<Country>(origin?.country ?? "france");
  const count = useMemo(() => fullBottles(cellar), [cellar]);
  const grapes = useMemo(() => insights(cellar).grapes, [cellar]);

  useEffect(() => {
    setArea(null);
    setPlace(null);
    if (focus) setCountry(originOf(focus)?.country ?? "france");
  }, [focus]);

  const links = focus ? LINKS.map((l) => ({ link: l, wines: kin(cellar, focus, l) })) : [];
  const usable = links.filter((l) => l.wines.length > 0);
  const current = usable.find((l) => l.link === link) ?? usable[0];
  const base = focus ? (current?.wines ?? []) : cellar.wines.filter((w) => count.has(w.id));
  const wines = base.filter((w) => !grape || grapesOf(w).includes(grape));
  const placed = wines.flatMap((wine) => {
    const from = originOf(wine);
    return from ? [{ wine, from, bottles: count.get(wine.id) ?? 0 }] : [];
  });
  const bottles = (list: { bottles: number }[]) => list.reduce((sum, p) => sum + p.bottles, 0);
  const away = wines.reduce((sum, w) => sum + (count.get(w.id) ?? 0), 0) - bottles(placed);
  const countries = (["france", "italy"] as const).filter((c) => placed.some((p) => p.from.country === c));
  const shown = countries.includes(country) ? country : (countries[0] ?? country);
  // A filter can empty the area we are in.
  const zone = area && placed.some((p) => p.from.country === shown && p.from.area === area) ? area : null;
  const scope = placed.filter(
    (p) => p.from.country === shown && (!zone || p.from.area === zone) && (place === null || !zone || (p.from.place ?? "") === place),
  );

  const spots = new Map<string, Spot>();
  for (const { from, bottles: n } of placed.filter((p) => p.from.country === shown)) {
    const key = `${from.area}|${from.place ?? ""}`;
    const spot = spots.get(key) ?? { place: from.place ?? "", area: from.area, at: from.at, bottles: 0 };
    spots.set(key, { ...spot, bottles: spot.bottles + n });
  }
  // Areas can be picked from the list below: bring the map back in front of the eyes.
  const top = useRef<HTMLElement>(null);
  const view = [focus?.id, shown, zone].join();
  const seen = useRef(view);
  useEffect(() => {
    if (seen.current !== view) top.current?.scrollIntoView({ block: "start" });
    seen.current = view;
  }, [view]);

  const areas = [...new Set(placed.filter((p) => p.from.country === shown).map((p) => p.from.area))]
    .map((name) => ({ name, bottles: bottles(placed.filter((p) => p.from.area === name)) }))
    .sort((a, b) => b.bottles - a.bottles);
  const worth = scope.reduce((sum, p) => sum + (p.wine.worth ?? 0) * p.bottles, 0);
  const title = zone ? place || (place === "" ? t.elsewhere : (t.areas[zone] ?? zone)) : t[shown];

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
                setArea(null);
                setPlace(null);
              }}
            />
          ) : (
            <p className="hint">{t.nothingLinked}</p>
          )}
        </>
      )}
      <div className="map-filters">
        {countries.length > 1 && (
          <Choices
            label={t.map}
            options={countries.map((c) => ({ value: c, label: t[c] }))}
            value={shown}
            onChange={(c) => {
              setCountry(c);
              setArea(null);
              setPlace(null);
            }}
          />
        )}
        {!focus && (
          <Field label={t.grape}>
            <select value={grape ?? ""} onChange={(e) => onGrape(e.target.value || null)}>
              <option value="">{t.allGrapes}</option>
              {[...grapes].sort((a, b) => a.name.localeCompare(b.name)).map((g) => <option key={g.name}>{g.name}</option>)}
            </select>
          </Field>
        )}
      </div>
      <WineMap
        country={shown}
        area={zone}
        place={place}
        spots={[...spots.values()]}
        focus={origin?.country === shown ? origin.at : null}
        onArea={(name) => {
          setArea(name);
          setPlace(null);
        }}
        onPlace={(name) => setPlace(name === place ? null : name)}
        onBack={() => {
          setArea(null);
          setPlace(null);
        }}
      />
      {!zone && areas.length > 0 && <p className="hint">{t.mapHint}</p>}
      {!zone && areas.length > 1 && (
        <div className="bars">
          {areas.map(({ name, bottles: n }) => (
            <button key={name} className="bar" onClick={() => setArea(name)}>
              <span>{t.areas[name] ?? name}</span>
              <i><b style={{ width: `${(n / areas[0].bottles) * 100}%` }} /></i>
              <span>{n}</span>
            </button>
          ))}
        </div>
      )}
      {/* Without a choice this would be the whole cellar over again. */}
      {scope.length > 0 && (zone || grape || focus) && (
        <>
          <h2>{title}</h2>
          <p className="hint">
            {[t.bottleCount(bottles(scope)), t.wineCount(scope.length), worth > 0 && euros(lang, Math.round(worth))].filter(Boolean).join(", ")}
          </p>
          <WineRows
            cellar={cellar}
            wines={scope.sort((a, b) => b.bottles - a.bottles).map((p) => p.wine)}
            right={(w) => t.bottleCount(count.get(w.id) ?? 0)}
            onOpen={onOpen}
          />
        </>
      )}
      {away > 0 && <p className="hint">{t.offMap(away)}</p>}
      <p className="hint credit">{t.mapCredit}</p>
    </section>
  );
}
