import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { elbow } from "../lib/callouts";
import { type Country, type LatLon, MAP, project } from "../lib/origin";
import { Arrow } from "./Guide";

export interface Spot {
  /** Appellation, as a filter and as shown. */
  place: string;
  name: string;
  area: string;
  at: LatLon;
  bottles: number;
}
interface View {
  x: number;
  y: number;
  w: number;
}

const LABEL = { height: 20, gap: 2, char: 6.9 };
/** Kept clear at the top of an area for the way back. */
const BACK = 52;
const MOVE_MS = 380;

/** Never closer than this share of the area, so that its outline still tells where we are. */
const CLOSEST = 0.3;
/** More names than this would cover the map: the dots stay, and the chosen one has its name. */
export const MOST_NAMES = 16;

/** The part of the map to show: everything, or the points of one area with room for their names. */
function viewOf(country: Country, area: string | null, points: LatLon[]): View {
  const { height, areas } = MAP[country];
  if (!area) return { x: 0, y: 0, w: 1000 };
  const [west, south, east, north] = areas[area].box;
  const a = project(country, [north, west]);
  const b = project(country, [south, east]);
  const ratio = height / 1000;
  const whole = Math.max(b.x - a.x, (b.y - a.y) / ratio) * 1.35;
  if (!points.length) return { x: (a.x + b.x) / 2 - whole / 2, y: (a.y + b.y) / 2 - (whole * ratio) / 2, w: whole };
  const at = points.map((p) => project(country, p));
  const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
  const [x, y] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  // Names stand on both sides, hence more room across than up and down.
  const spread = Math.max((Math.max(...xs) - Math.min(...xs)) * 2.6, ((Math.max(...ys) - Math.min(...ys)) / ratio) * 1.5);
  const w = Math.min(whole, Math.max(spread, whole * CLOSEST));
  return { x: x - w / 2, y: y - (w * ratio) / 2, w };
}

export function WineMap({
  country, area, place, spots, focus, onArea, onPlace, onBack,
}: {
  country: Country;
  area: string | null;
  place: string | null;
  spots: Spot[];
  /** The wine we came from. */
  focus: LatLon | null;
  onArea: (area: string) => void;
  onPlace: (place: string) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const points = area ? spots.filter((s) => s.area === area).map((s) => s.at) : [];
  const [view, setView] = useState<View>(() => viewOf(country, area, points));
  const now = useRef(view);

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const shownCountry = useRef(country);
  useEffect(() => {
    const [from, to] = [now.current, viewOf(country, area, points)];
    const jump = shownCountry.current !== country || matchMedia("(prefers-reduced-motion: reduce)").matches;
    shownCountry.current = country;
    const start = performance.now();
    let frame = requestAnimationFrame(function move(time) {
      const k = jump ? 1 : Math.min(1, Math.max(0, (time - start) / MOVE_MS));
      const e = 1 - (1 - k) ** 3;
      now.current = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e };
      setView(now.current);
      if (k < 1) frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [country, area, points.join("|")]);

  const { height, areas } = MAP[country];
  const tall = (width * height) / 1000;
  const k = width / view.w;
  const at = (point: LatLon) => {
    const p = project(country, point);
    return { x: (p.x - view.x) * k, y: (p.y - view.y) * k };
  };
  const count = new Map<string, number>();
  for (const s of spots) count.set(s.area, (count.get(s.area) ?? 0) + s.bottles);
  const most = Math.max(1, ...count.values());
  const here = area ? spots.filter((s) => s.area === area) : [];
  const key = (e: React.KeyboardEvent, act: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      act();
    }
  };

  return (
    <div className="wine-map" ref={box} style={{ aspectRatio: `1000 / ${height}` }}>
      {width > 0 && (
        <svg width={width} height={tall} role="group" aria-label={t.map}>
          <g transform={`scale(${k}) translate(${-view.x} ${-view.y})`}>
            <path className="land" d={areas.land.path} />
            {Object.entries(areas).map(([name, { path }]) => {
              const bottles = count.get(name) ?? 0;
              if (name === "land") return null;
              if (!bottles) return <path key={name} className="area" d={path} />;
              // Four shades of one colour: more bottles, darker.
              const shade = Math.min(4, 1 + Math.floor(Math.sqrt(bottles / most) * 3.99));
              return (
                <path
                  key={name}
                  className={`area shade-${shade}${area && area !== name ? " aside" : ""}`}
                  d={path}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t.areas[name] ?? name}, ${t.bottleCount(bottles)}`}
                  onClick={() => onArea(name)}
                  onKeyDown={(e) => key(e, () => onArea(name))}
                >
                  <title>{`${t.areas[name] ?? name}, ${t.bottleCount(bottles)}`}</title>
                </path>
              );
            })}
          </g>
          {!area &&
            [...count].map(([name, bottles]) => {
              const p = at(areas[name].at as LatLon);
              return (
                <g key={name} className="count" transform={`translate(${p.x} ${p.y})`}>
                  <circle r={bottles > 99 ? 15 : 12} />
                  <text dy="0.35em">{bottles}</text>
                </g>
              );
            })}
          {area && <Places spots={here} place={place} at={at} width={width} tall={tall} onPlace={onPlace} onKey={key} />}
          {focus && <circle className="focus" cx={at(focus).x} cy={at(focus).y} r={area ? 13 : 17} />}
        </svg>
      )}
      {area && <button className="map-back" onClick={onBack}><Arrow back />{t[country]}</button>}
    </div>
  );
}

/** Estates of one town would hide each other: they stand in a ring around it. */
function spread<T extends { x: number; y: number }>(dots: T[]): T[] {
  const towns = new Map<string, T[]>();
  for (const d of dots) towns.set(`${Math.round(d.x)},${Math.round(d.y)}`, [...(towns.get(`${Math.round(d.x)},${Math.round(d.y)}`) ?? []), d]);
  return [...towns.values()].flatMap((same) => {
    if (same.length === 1) return same;
    const radius = 7 + same.length * 2;
    return same.map((d, i) => {
      const angle = (2 * Math.PI * i) / same.length;
      return { ...d, x: d.x + Math.cos(angle) * radius, y: d.y + Math.sin(angle) * radius };
    });
  });
}

/** Appellations as dots, with their names in two columns so that neighbours stay readable. */
function Places({ spots, place, at, width, tall, onPlace, onKey }: {
  spots: Spot[];
  place: string | null;
  at: (p: LatLon) => { x: number; y: number };
  width: number;
  tall: number;
  onPlace: (place: string) => void;
  onKey: (e: React.KeyboardEvent, act: () => void) => void;
}) {
  const dots = spread(spots.map((spot) => ({ spot, ...at(spot.at), r: 5 + Math.min(9, Math.sqrt(spot.bottles) * 1.8), name: `${spot.name} (${spot.bottles})` })))
    .sort((a, b) => a.x - b.x);
  const wide = (name: string) => Math.min(width * 0.46, name.length * LABEL.char + 12);
  // Half of the names on each side, unless a name would hide its own dot there.
  const sides: (typeof dots)[] = [[], []];
  dots.forEach((d, i) => {
    const need = wide(d.name) + d.r + 8;
    const [left, right] = [d.x > need, width - d.x > need];
    sides[left === right ? Number(i >= Math.floor(dots.length / 2)) : Number(right)].push(d);
  });
  const step = LABEL.height + LABEL.gap;
  const crowded = dots.length > MOST_NAMES;
  return (
    <>
      {sides.map((side, right) => {
        const sorted = [...side].sort((a, b) => a.y - b.y);
        const tops: number[] = [];
        sorted.forEach((d, i) => tops.push(Math.max(d.y - LABEL.height / 2, i ? tops[i - 1] + step : right ? 4 : BACK)));
        // Too low: push the column back up from its last name.
        for (let i = tops.length - 1, limit = tall - LABEL.height - 4; i >= 0; i--, limit = tops[i + 1] - step) tops[i] = Math.min(tops[i], limit);
        return sorted.map((d, i) => {
          const w = wide(d.name);
          const room = w < d.name.length * LABEL.char + 12 ? Math.floor((w - 12) / LABEL.char) : d.name.length;
          const tag = { x: right ? width - w - 4 : 4, y: crowded ? Math.max(4, Math.min(d.y - LABEL.height / 2, tall - LABEL.height - 4)) : tops[i], width: w, height: LABEL.height };
          const chosen = place === d.spot.place;
          const named = !crowded || chosen;
          return (
            <g
              key={d.spot.place}
              className={`place${chosen ? " chosen" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={d.name}
              aria-pressed={chosen}
              onClick={() => onPlace(d.spot.place)}
              onKeyDown={(e) => onKey(e, () => onPlace(d.spot.place))}
            >
              {named && <polyline points={elbow(tag, d, d.r).map((p) => `${p.x},${p.y}`).join(" ")} />}
              <circle cx={d.x} cy={d.y} r={d.r} />
              {named && <rect {...tag} rx={3} />}
              {named && <text x={tag.x + 6} y={tag.y + LABEL.height / 2} dy="0.35em">{d.name.length > room ? `${d.name.slice(0, room - 1)}…` : d.name}</text>}
            </g>
          );
        });
      })}
    </>
  );
}
