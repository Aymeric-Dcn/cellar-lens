import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { isUnknown, similarNeighbours, toRead } from "../lib/groups";
import type { Pick } from "../lib/guide";
import { CellarScene, type Spot } from "../scene/CellarScene";
import { stockOf } from "../lib/stock";
import { neighbours, zonesOf } from "../lib/zones";
import type { Cellar, Rack, Slot } from "../types";
import { Arrow, DishBar, GuideCard, NameTags } from "./Guide";
import { PlanSheet } from "./PlanSheet";
import { Choices } from "./ui";

/** Screen height hidden by the card with the arrows. */
const CARD = 190;

/** Bottles to walk through, and the one we are at. */
export interface Guide {
  /** Those on screen now. */
  picks: Pick[];
  /** How many came before them, how many there are in all, and how many the next page adds. */
  from: number;
  total: number;
  more: number;
  /** Offered once there are no more of the others. */
  past: number;
  old: boolean;
  onMore: () => void;
  title: string;
  note: string;
  at: number | null;
  onStep: (at: number | null) => void;
  onList?: () => void;
}

export interface Selection {
  slot: Slot | null;
  bottleId: number | null;
}

/** The model is sharp and loads at once. The scan is heavy, so it waits to be asked for. */
function prefersScan() {
  try {
    return localStorage.getItem("view") === "real";
  } catch {
    return false;
  }
}

export function CellarView({
  cellar: everything, place, onPlace, selection, highlight, inset, facing, onFace, onSelect, picked, onPick, onIdentify, onEmpty, onHighlightSoon, onShowPast, onShowLow, onShowToRead, onClearHighlight, dish, onDish, guide, onEditRack, onAddRack,
}: {
  cellar: Cellar;
  place: string;
  onPlace: (place: string) => void;
  selection: Selection | null;
  highlight: Set<number> | null;
  inset: number;
  facing: number | null;
  onFace: (rackId: number | null) => void;
  onSelect: (selection: Selection) => void;
  /** Bottles picked by hand, or null outside of the selection mode. */
  picked: Set<number> | null;
  onPick: (picked: Set<number> | null) => void;
  onIdentify: (bottleIds: number[]) => void;
  onEmpty: (bottleIds: number[]) => void;
  onHighlightSoon: () => void;
  onShowPast: () => void;
  onShowLow: () => void;
  onShowToRead: () => void;
  onClearHighlight: () => void;
  dish: string;
  onDish: (dish: string) => void;
  guide: Guide | null;
  onEditRack: (rack: Rack) => void;
  onAddRack: () => void;
}) {
  const { t } = useI18n();
  const places = [...new Set(everything.racks.map((r) => r.place))].sort();
  const shown = places.includes(place) ? place : (places[0] ?? "");
  /** One cellar at a time. The room and the bottles without a slot go with the main one. */
  const cellar = useMemo(() => {
    const racks = everything.racks.filter((r) => r.place === shown);
    const ids = new Set(racks.map((r) => r.id));
    return {
      ...everything,
      racks,
      room: shown === "" ? everything.room : null,
      bottles: everything.bottles.filter((b) => (b.rack_id === null ? shown === "" : ids.has(b.rack_id))),
    };
  }, [everything, shown]);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CellarScene>(null);
  const [real, setReal] = useState(prefersScan);
  const [no3d, setNo3d] = useState(false);
  const [scan, setScan] = useState<"idle" | "loading" | "failed">("idle");
  const select = useRef(onSelect);
  const waiting = (id: number | null) => everything.bottles.some((b) => b.id === id && isUnknown(b));
  select.current = (next) => {
    if (!picked) return onSelect(next);
    if (next.bottleId === null || !waiting(next.bottleId)) return;
    const after = new Set(picked);
    if (!after.delete(next.bottleId)) after.add(next.bottleId);
    onPick(after);
  };
  const circle = useRef<(ids: number[]) => void>(() => undefined);
  circle.current = (ids) => picked && onPick(new Set([...picked, ...ids.filter(waiting)]));

  useEffect(() => {
    let created: CellarScene;
    try {
      created = new CellarScene(host.current!, (slot, bottleId) => select.current({ slot, bottleId }), (ids) => circle.current(ids));
    } catch (error) {
      // No WebGL: hardware acceleration is off, or the graphics card is blocked.
      console.error(error);
      setNo3d(true);
      return;
    }
    scene.current = created;
    return () => {
      scene.current = null;
      created.dispose();
    };
  }, []);
  useEffect(() => scene.current?.setCellar(cellar), [cellar]);
  const version = cellar.room?.scan;
  useEffect(() => {
    if (!version) return;
    let current = true;
    setScan(real ? "loading" : "idle");
    scene.current?.showScan(real).then(
      () => current && setScan("idle"),
      () => current && setScan("failed"),
    );
    return () => {
      current = false;
    };
  }, [real, version]);
  useEffect(() => scene.current?.setHighlight(highlight), [highlight]);
  useEffect(() => scene.current?.setPicked(picked), [picked]);
  const stop = guide && guide.at !== null ? guide.picks[guide.at] : undefined;
  useEffect(() => scene.current?.setInset(inset || (stop ? CARD : 0)), [inset, stop]);
  useEffect(() => scene.current?.face(facing), [facing, cellar]);
  useEffect(() => {
    const { bottle } = stop ?? {};
    const there = bottle ? { rack_id: bottle.rack_id!, row: bottle.row!, col: bottle.col! } : null;
    scene.current?.focus(selection ? selection.slot : there, (selection ? selection.bottleId : bottle?.id) ?? null);
    // A new cellar rebuilds the racks, so the pulled bottle has to come out again.
  }, [selection, cellar, stop]);

  /** Names are for the view of the whole cellar: up close, the card tells which bottle it is. */
  const named = useMemo(() => {
    if (!guide || selection || picked || stop || no3d) return [];
    const here = new Set(cellar.racks.map((r) => r.id));
    return guide.picks.filter((p) => here.has(p.bottle.rack_id!));
  }, [guide?.picks, selection, picked, stop, no3d, cellar]);
  const [view, setView] = useState<{ spots: Spot[]; width: number; height: number }>({ spots: [], width: 1, height: 1 });
  useEffect(() => {
    const { clientWidth: width, clientHeight: height } = host.current!;
    const tell = (spots: Spot[]) => setView({ spots, width: host.current?.clientWidth ?? width, height: host.current?.clientHeight ?? height });
    scene.current?.watch(named.map((p) => p.bottle.id), named.length ? tell : null);
  }, [named]);

  const soon = cellar.wines.filter((w) => w.status === "drink_soon").map((w) => w.id);
  const all = cellar.bottles.filter((b) => !b.opened_at);
  const inside = all.filter((b) => !b.empty);
  const rack = cellar.racks.find((r) => r.id === facing);
  /** Look-alikes around a first bottle, offered but never added on their own. */
  const first = picked?.size === 1 ? all.find((b) => picked.has(b.id)) : undefined;
  const similar = first ? similarNeighbours(all, first).slice(1).map((b) => b.id) : [];
  const [plan, setPlan] = useState(false);
  const zones = useMemo(() => zonesOf(cellar.racks), [cellar.racks]);
  const beside = facing === null ? null : neighbours(zones, facing);
  const counts = new Map<number, number>();
  for (const b of all) if (b.rack_id !== null) counts.set(b.rack_id, (counts.get(b.rack_id) ?? 0) + 1);
  const held = all.filter((b) => b.rack_id === facing).length;
  const soonCount = inside.filter((b) => b.wine_id !== null && soon.includes(b.wine_id)).length;
  const faded = new Set(cellar.wines.filter((w) => w.status === "past").map((w) => w.id));
  const pastCount = inside.filter((b) => b.wine_id !== null && faded.has(b.wine_id)).length;
  const readCount = useMemo(() => toRead(everything.bottles).length, [everything]);
  const lowCount = useMemo(() => [...stockOf(everything).values()].filter((s) => s.level === "last" || s.level === "low").length, [everything]);
  const unknown = inside.filter(isUnknown).length;
  return (
    <div className="cellar">
      <div
        ref={host}
        className="scene"
        role="img"
        aria-label={t.cellar}
        // Touching the cellar puts the keyboard away.
        onPointerDown={() => (document.activeElement as HTMLElement | null)?.blur()}
      />
      {named.length > 0 && guide && (
        <NameTags
          picks={guide.picks}
          from={guide.from}
          spots={view.spots.filter((s) => named.some((p) => p.bottle.id === s.id))}
          size={view}
          onOpen={guide.onStep}
        />
      )}
      {no3d && cellar.racks.length > 0 && !selection && (
        <div className="notice" role="alert">
          <h1>{t.no3d}</h1>
          <p>{t.no3dHint}</p>
        </div>
      )}
      {cellar.racks.length === 0 ? (
        <div className="welcome">
          <h1>{t.noRacks}</h1>
          <p>{t.noRacksHint}</p>
          <button className="primary" onClick={onAddRack}>{t.addRack}</button>
        </div>
      ) : (
        !selection && (
          <>
            <div className="overview">
              <p>
                {t.bottleCount(inside.length)}
                {all.length > inside.length && <small>{t.plusEmpty(all.length - inside.length)}</small>}
                {unknown > 0 && <small>{t.toIdentify(unknown)}</small>}
              </p>
              {highlight || guide ? (
                <button className="leave" onClick={onClearHighlight}>{t.clearHighlight}</button>
              ) : (
                soonCount > 0 && <button className="soon" onClick={onHighlightSoon}>{t.drinkSoonCount(soonCount)}</button>
              )}
            </div>
            {!picked && !stop && inside.some((b) => b.wine_id !== null) && <DishBar dish={dish} onDish={onDish} />}
            {guide && !picked && (
              <GuideCard
                {...guide}
                cellar={everything}
                place={shown}
                onOpen={() => stop && onSelect({ bottleId: stop.bottle.id, slot: { rack_id: stop.bottle.rack_id!, row: stop.bottle.row!, col: stop.bottle.col! } })}
                onPlace={onPlace}
              />
            )}
            <div className="racks-panel" hidden={!!guide && !picked}>
              {!rack && !picked && (places.length > 1 || (version && !no3d)) && (
                <div className="view-switch">
                  {places.length > 1 && (
                    <Choices
                      label={t.places}
                      options={places.map((p) => ({ value: p, label: p || t.mainPlace }))}
                      value={shown}
                      onChange={onPlace}
                    />
                  )}
                  {version && !no3d && (
                <Choices
                  label={t.view}
                  options={[{ value: false as boolean, label: t.viewModel }, { value: true as boolean, label: t.viewReal }]}
                  value={real}
                  onChange={(on) => {
                    setReal(on);
                    try {
                      localStorage.setItem("view", on ? "real" : "model");
                    } catch {
                      // Private browsing: the choice lasts until the page closes.
                    }
                  }}
                />
                  )}
                {scan !== "idle" && <p role="status">{scan === "loading" ? t.scanLoading : t.scanFailed}</p>}
              </div>
            )}
              {picked && (
                <div className={picked.size ? "rack-card pick-card" : "rack-card"}>
                  {/* The hint gives its room back to the bottles once it is understood. */}
                  <p role="status">
                    {picked.size ? <strong>{t.picked(picked.size)}</strong> : <span className="pick-hint">{t.pickHint}</span>}
                  </p>
                  {similar.length > 0 && (
                    <button onClick={() => onPick(new Set([...picked, ...similar]))}>{t.addSimilar(similar.length)}</button>
                  )}
                  {picked.size ? (
                    <div>
                      <button className="primary" onClick={() => onIdentify([...picked])}>{t.identify}</button>
                      <button onClick={() => onEmpty([...picked])}>{t.empties}</button>
                      <button onClick={() => onPick(new Set())}>{t.cancel}</button>
                    </div>
                  ) : (
                    <button onClick={() => onPick(null)}>{t.leavePick}</button>
                  )}
                </div>
              )}
              {rack && !picked && (
                <div className="rack-card facing-card">
                  {beside && <button className="arrow" aria-label={t.goTo(beside[0].name)} onClick={() => onFace(beside[0].id)}><Arrow back /></button>}
                  <p>
                    <strong>{rack.name}</strong>
                    <span>{t.rackCount(held, rack.rows * rack.cols - rack.missing.length - held)}</span>
                  </p>
                  {beside && <button className="arrow" aria-label={t.goTo(beside[1].name)} onClick={() => onFace(beside[1].id)}><Arrow /></button>}
                  <div>
                    <button onClick={() => setPlan(true)}>{t.plan}</button>
                    <button onClick={() => onEditRack(rack)}>{t.editShort}</button>
                    <button onClick={() => onFace(null)}>{t.overview}</button>
                  </div>
                </div>
              )}
              <div className="racks-bar">
                {(!rack || picked) && <button className="plan-open" onClick={() => setPlan(true)}>{t.plan}</button>}
                {!picked && unknown > 0 && <button className="pick" onClick={() => onPick(new Set())}>{t.pick}</button>}
                {!picked && readCount > 0 && <button onClick={onShowToRead}>{t.readCount(readCount)}</button>}
                {!picked && lowCount > 0 && <button onClick={onShowLow}>{t.lowCount(lowCount)}</button>}
                {!picked && pastCount > 0 && <button onClick={onShowPast}>{t.pastCount(pastCount)}</button>}
              </div>
            </div>
            {plan && (
              <PlanSheet
                places={places}
                place={shown}
                onPlace={onPlace}
                zones={zones}
                counts={counts}
                facing={facing}
                onGo={(id) => {
                  setPlan(false);
                  onFace(id);
                }}
                onAdd={() => {
                  setPlan(false);
                  onAddRack();
                }}
                onClose={() => setPlan(false)}
              />
            )}
          </>
        )
      )}
    </div>
  );
}
