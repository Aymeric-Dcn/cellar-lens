import { useEffect, useRef } from "react";
import { useI18n } from "../i18n";
import { CellarScene } from "../scene/CellarScene";
import type { Cellar, Rack, Slot } from "../types";

export interface Selection {
  slot: Slot | null;
  bottleId: number | null;
}

export function CellarView({
  cellar, selection, highlight, inset, onSelect, onHighlightSoon, onClearHighlight, onEditRack, onAddRack,
}: {
  cellar: Cellar;
  selection: Selection | null;
  highlight: Set<number> | null;
  inset: number;
  onSelect: (selection: Selection) => void;
  onHighlightSoon: () => void;
  onClearHighlight: () => void;
  onEditRack: (rack: Rack) => void;
  onAddRack: () => void;
}) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CellarScene>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    const created = new CellarScene(host.current!, (slot, bottleId) => select.current({ slot, bottleId }));
    scene.current = created;
    return () => created.dispose();
  }, []);
  useEffect(() => scene.current?.setCellar(cellar), [cellar]);
  useEffect(() => scene.current?.setHighlight(highlight), [highlight]);
  useEffect(() => scene.current?.setInset(inset), [inset]);
  useEffect(() => {
    scene.current?.focus(selection?.slot ?? null, selection?.bottleId ?? null);
    // A new cellar rebuilds the racks, so the pulled bottle has to come out again.
  }, [selection, cellar]);

  const soon = cellar.wines.filter((w) => w.status === "drink_soon").map((w) => w.id);
  const inside = cellar.bottles.filter((b) => !b.opened_at);
  const soonCount = inside.filter((b) => b.wine_id !== null && soon.includes(b.wine_id)).length;
  const unknown = inside.filter((b) => b.wine_id === null).length;
  return (
    <div className="cellar">
      <div ref={host} className="scene" role="img" aria-label={t.cellar} />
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
                {unknown > 0 && <small>{t.toIdentify(unknown)}</small>}
              </p>
              {highlight ? (
                <button onClick={onClearHighlight}>{t.clearHighlight}</button>
              ) : (
                soonCount > 0 && <button className="soon" onClick={onHighlightSoon}>{t.drinkSoonCount(soonCount)}</button>
              )}
            </div>
            <div className="racks-bar">
              {cellar.racks.map((rack) => (
                <button key={rack.id} onClick={() => onEditRack(rack)}>{rack.name}</button>
              ))}
              <button onClick={onAddRack}>{t.addRack}</button>
            </div>
          </>
        )
      )}
    </div>
  );
}
