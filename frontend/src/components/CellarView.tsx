import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { CellarScene } from "../scene/CellarScene";
import type { Cellar, Rack, Slot } from "../types";
import { Choices } from "./ui";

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
  cellar: everything, place, onPlace, selection, highlight, inset, facing, onFace, onSelect, onHighlightSoon, onClearHighlight, onEditRack, onAddRack,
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
  onHighlightSoon: () => void;
  onClearHighlight: () => void;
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
  select.current = onSelect;

  useEffect(() => {
    let created: CellarScene;
    try {
      created = new CellarScene(host.current!, (slot, bottleId) => select.current({ slot, bottleId }));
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
  useEffect(() => scene.current?.setInset(inset), [inset]);
  useEffect(() => scene.current?.face(facing), [facing, cellar]);
  useEffect(() => {
    scene.current?.focus(selection?.slot ?? null, selection?.bottleId ?? null);
    // A new cellar rebuilds the racks, so the pulled bottle has to come out again.
  }, [selection, cellar]);

  const soon = cellar.wines.filter((w) => w.status === "drink_soon").map((w) => w.id);
  const all = cellar.bottles.filter((b) => !b.opened_at);
  const inside = all.filter((b) => !b.empty);
  const rack = cellar.racks.find((r) => r.id === facing);
  const held = all.filter((b) => b.rack_id === facing).length;
  const soonCount = inside.filter((b) => b.wine_id !== null && soon.includes(b.wine_id)).length;
  const unknown = inside.filter((b) => b.wine_id === null).length;
  return (
    <div className="cellar">
      <div ref={host} className="scene" role="img" aria-label={t.cellar} />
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
              {highlight ? (
                <button onClick={onClearHighlight}>{t.clearHighlight}</button>
              ) : (
                soonCount > 0 && <button className="soon" onClick={onHighlightSoon}>{t.drinkSoonCount(soonCount)}</button>
              )}
            </div>
            <div className="racks-panel">
              {!rack && (places.length > 1 || (version && !no3d)) && (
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
              {rack && (
                <div className="rack-card">
                  <p>
                    <strong>{rack.name}</strong>
                    <span>{t.rackCount(held, rack.rows * rack.cols - rack.missing.length - held)}</span>
                  </p>
                  <button onClick={() => onEditRack(rack)}>{t.editShort}</button>
                  <button onClick={() => onFace(null)}>{t.overview}</button>
                </div>
              )}
              <div className="racks-bar">
                {cellar.racks.map((r) => (
                  <button key={r.id} aria-pressed={r.id === facing} onClick={() => onFace(r.id === facing ? null : r.id)}>
                    {r.name}
                  </button>
                ))}
                <button onClick={onAddRack}>{t.addRack}</button>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
