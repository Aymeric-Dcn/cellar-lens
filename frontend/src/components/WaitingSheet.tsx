import { useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import { localReading, type Waiting } from "../lib/changes";
import { outbox } from "../lib/outbox";
import type { Cellar, Slot } from "../types";
import { Message, Sheet, wineTitle } from "./ui";

/** What this phone has not sent yet, and what the server would not take. */
export function WaitingSheet({ cellar, waiting, onClose, onRetry }: {
  /** With the changes already made, so that bottles are where the person sees them. */
  cellar: Cellar;
  waiting: Waiting[];
  onClose: () => void;
  onRetry: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [error, setError] = useState("");
  const run = (action: () => Promise<unknown>) => {
    setError("");
    action().then(onRetry).catch((e) => setError(errorText(t, e)));
  };
  const nameOf = (wineId: number | null | undefined) => {
    const wine = cellar.wines.find((w) => w.id === wineId);
    return wine ? [wineTitle(wine), wine.vintage].filter(Boolean).join(" ") : t.unknownBottle;
  };
  const placeOf = (slot: Slot | null | undefined) => {
    const rack = cellar.racks.find((r) => r.id === slot?.rack_id);
    return rack && slot ? t.slotName(rack.name, slot.row + 1, slot.col + 1) : t.unplaced;
  };
  const describe = ({ change }: Waiting): [string, string] => {
    const subject = (id: number) => nameOf(cellar.bottles.find((b) => b.id === id)?.wine_id);
    switch (change.kind) {
      case "open": return [t.didOpen, subject(change.id)];
      case "restore": return [t.didRestore, subject(change.id)];
      case "move": return [t.didMove, `${subject(change.id)}, ${placeOf(change.slot)}`];
      case "empty": return [change.empty ? t.didEmpty : t.didFull, change.ids.length > 1 ? t.bottleCount(change.ids.length) : subject(change.ids[0])];
      case "delete": return [t.notThere, subject(change.id)];
      case "shop": return [change.wanted ? t.addToListLong : t.offList, nameOf(change.id)];
      case "add": return [t.addBottles(change.slots.length + change.unplaced), `${nameOf(change.wine_id)}, ${placeOf(change.slots[0])}`];
      case "reading": return [t.photoTaken, placeOf(change.slots[0])];
    }
  };
  return (
    <Sheet title={t.waitingTitle} onClose={onClose}>
      <p className="hint">{t.waitingHint}</p>
      <ul className="suggestions">
        {waiting.map((w) => {
          const [what, which] = describe(w);
          const { change } = w;
          const placed = (change.kind === "reading" || change.kind === "add") && change.slots.length > 0;
          return (
            <li key={w.n} className="waiting">
              {change.kind === "reading" && <img src={api.readingUrl(localReading(w.key))} alt={t.labelPhoto} />}
              <div>
                <strong>{what}</strong>
                <span>{which}</span>
                <small>{new Date(w.at).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" })}</small>
                {w.refused !== undefined && <p className="refused">{w.refused === 409 ? t.errTaken : w.refused === 404 ? t.goneMeanwhile : t.errOther}</p>}
                <div className="actions">
                  {w.refused !== undefined && <button onClick={() => run(() => outbox.edit(w.n, { refused: undefined }))}>{t.retry}</button>}
                  {w.refused === 409 && placed && (
                    <button onClick={() => run(() => outbox.edit(w.n, {
                      refused: undefined,
                      change: { ...change, slots: [], unplaced: change.unplaced + change.slots.length },
                    }))}>{t.keepUnplaced}</button>
                  )}
                  {/* One that may have arrived can no longer be called back. */}
                  {(w.refused !== undefined || !w.tried) && (
                    <button className="danger" onClick={() => confirm(t.forgetAsk) && run(() => outbox.remove(w.n))}>{t.forget}</button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {error && <Message>{error}</Message>}
    </Sheet>
  );
}
