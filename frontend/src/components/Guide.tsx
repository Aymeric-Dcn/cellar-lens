import { useRef } from "react";
import { useI18n } from "../i18n";
import { type Callout, elbow, layoutCallouts } from "../lib/callouts";
import { type Pick, step } from "../lib/guide";
import type { Spot } from "../scene/CellarScene";
import type { Cellar } from "../types";
import { wineTitle } from "./ui";

/** Kept clear for the buttons at the top and the card at the bottom. */
const TOP = 138;
const BOTTOM = 176;
/** Bottles at the far end of the cellar are tiny: their ring stays visible. */
const MIN_RING = 9;
/** Room on both sides for the lines to bend. */
const MARGIN = 36;
const LINE = 52;

function useWhy() {
  const { t } = useI18n();
  return (pick: Pick) => pick.pairing ? `${t[pick.pairing]}, ${t[pick.status].toLowerCase()}` : t[pick.status];
}

/** The names of the bottles, each tied to its place in the 3D view by a bent line. */
export function NameTags({
  picks, from, spots, size, onOpen,
}: {
  picks: Pick[];
  from: number;
  spots: Spot[];
  size: { width: number; height: number };
  onOpen: (index: number) => void;
}) {
  const { t } = useI18n();
  const previous = useRef<Callout[]>([]);
  const tag = { width: Math.min(200, (size.width - 2 * MARGIN - 8) / 2), height: 50 };
  const area = { x: MARGIN, y: TOP, width: size.width - 2 * MARGIN, height: Math.max(tag.height, size.height - TOP - BOTTOM) };
  const targets = spots.map((spot) => ({
    id: spot.id,
    anchor: spot.seen ? { x: spot.x, y: spot.y } : towards(spot, size, area),
    radius: spot.seen ? Math.max(MIN_RING, spot.radius) : 4,
    // Up close, the ring drawn around the bottle itself is enough.
    mark: spot.seen ? (spot.radius < MIN_RING ? "ring" : "") : "beyond",
  }));
  const tags = layoutCallouts(targets, area, tag, [], previous.current, LINE);
  previous.current = tags;
  /** Room for one reason: what cannot wait comes first. */
  const short = ({ pairing, status }: Pick) => (pairing && status !== "drink_soon" && status !== "past" ? t[pairing] : t[status]);
  const pairs = tags.flatMap((box) => {
    const index = picks.findIndex((p) => p.bottle.id === box.id);
    const target = targets.find((x) => x.id === box.id)!;
    return index < 0 ? [] : [{ box, index, target, line: elbow(box, target.anchor, target.radius) }];
  });
  return (
    <>
      <svg className="name-lines" width={size.width} height={size.height} aria-hidden="true">
        {pairs.map(({ box, target, line }) => (
          <g key={box.id}>
            <polyline className="lead" points={line.map((p) => `${p.x},${p.y}`).join(" ")} />
            {target.mark && <circle className={target.mark} cx={target.anchor.x} cy={target.anchor.y} r={target.radius} />}
          </g>
        ))}
      </svg>
      {pairs.map(({ box, index }) => (
        <button
          key={box.id}
          className="tag name-tag"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
          onClick={() => onOpen(index)}
        >
          <strong>{from + index + 1}. {wineTitle(picks[index].wine)}</strong>
          <span>{short(picks[index])}</span>
        </button>
      ))}
    </>
  );
}

/** A bottle out of view: its line leaves by the side it is on. */
function towards(spot: Spot, size: { width: number; height: number }, area: { x: number; y: number; width: number; height: number }) {
  const middle = { x: size.width / 2, y: area.y + area.height / 2 };
  let { x, y } = spot;
  if (!spot.radius) {
    // Behind us only the direction counts, so follow it to the edge of the screen.
    const [dx, dy] = [x - middle.x || 1, y - middle.y];
    const k = Math.min(size.width / 2 / Math.abs(dx), area.height / 2 / (Math.abs(dy) || 1));
    [x, y] = [middle.x + dx * k, middle.y + dy * k];
  }
  // On a phone the card takes the whole width: stop above it.
  const floor = size.width < 560 ? area.y + area.height : size.height - 6;
  return { x: Math.min(Math.max(x, 6), size.width - 6), y: Math.min(Math.max(y, area.y), floor) };
}

/** Arrows to go from one bottle to the next. */
export function GuideCard({
  cellar, picks, from, total, more, past, old, onMore, at, title, note, place, onStep, onOpen, onPlace, onList,
}: {
  cellar: Cellar;
  picks: Pick[];
  from: number;
  total: number;
  more: number;
  past: number;
  old: boolean;
  onMore: () => void;
  at: number | null;
  title: string;
  note: string;
  /** The cellar on screen. */
  place: string;
  onStep: (at: number | null) => void;
  onOpen: () => void;
  onPlace: (place: string) => void;
  onList?: () => void;
}) {
  const { t } = useI18n();
  const why = useWhy();
  const pick = at === null ? undefined : picks[at];
  const rack = cellar.racks.find((r) => r.id === pick?.bottle.rack_id);
  const others = [...new Set(picks.map((p) => p.place))].filter((p) => p !== place);
  /** None of these will do: a few others, down to the last. */
  const another = (more > 0 || past > 0 || from > 0 || old) && (
    <button className="more" onClick={onMore}>{more ? t.morePicks(more) : past ? t.pastCount(past) : t.firstPicks}</button>
  );
  return (
    <div className="guide" role="group" aria-label={title}>
      <button className="arrow" aria-label={t.previousBottle} disabled={!picks.length} onClick={() => onStep(step(at, -1, picks.length))}>
        <Arrow back />
      </button>
      {pick ? (
        <button className="guide-wine" onClick={onOpen} aria-live="polite">
          <strong>{[wineTitle(pick.wine), pick.wine.vintage].filter(Boolean).join(" ")}</strong>
          <span>{why(pick)}</span>
          <span>{rack && t.slotName(rack.name, pick.bottle.row! + 1, pick.bottle.col! + 1)}</span>
        </button>
      ) : (
        <p className="guide-wine" role="status">
          <strong>{title}</strong>
          <span>{picks.length ? note || t.guideHint : t.noMatch}</span>
        </p>
      )}
      <button className="arrow" aria-label={t.nextBottle} disabled={!picks.length} onClick={() => onStep(step(at, 1, picks.length))}>
        <Arrow />
      </button>
      <div className="guide-more">
        {pick ? (
          <>
            <span>{t.stepOf(from + at! + 1, total)}</span>
            <button className="quiet" onClick={() => onStep(null)}>{t.backToPicks}</button>
            {another}
          </>
        ) : (
          <>
            {others.map((p) => (
              <button key={p} className="quiet" onClick={() => onPlace(p)}>
                {t.alsoIn(picks.filter((x) => x.place === p).length, p || t.mainPlace)}
              </button>
            ))}
            {another}
            {onList && <button className="quiet" onClick={onList}>{t.fullList}</button>}
          </>
        )}
      </div>
    </div>
  );
}

export const Arrow = ({ back = false }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={back ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
  </svg>
);

/** "What are you eating?", asked over the 3D view. */
export function DishBar({ dish, onDish }: { dish: string; onDish: (dish: string) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="dish-bar">
      <input
        ref={input}
        type="search"
        value={dish}
        aria-label={t.whatEat}
        placeholder={t.whatEat}
        maxLength={200}
        enterKeyHint="search"
        onChange={(e) => onDish(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <div className="dish-ideas">
        {t.dishIdeas.map((idea) => (
          <button
            key={idea}
            // Keeps the focus in the field, or the ideas would vanish before the tap lands.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              onDish(idea);
              input.current?.blur();
            }}
          >
            {idea}
          </button>
        ))}
      </div>
    </div>
  );
}
