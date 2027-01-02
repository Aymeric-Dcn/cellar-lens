import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import { mayBeSame } from "../lib/duplicates";
import { isUnknown } from "../lib/groups";
import type { Cellar, LabelDraft, Slot, WineIn } from "../types";
import type { Selection } from "./CellarView";
import { PhotoButton } from "./PhotoButton";
import { sameSlot, SlotPicker, toggleSlot } from "./SlotPicker";
import { Field, Message, NumberField, Sheet, wineSubtitle, wineTitle } from "./ui";
import { emptyWine, WineForm } from "./WineForm";

const LATER = "read-later";
/** Someone who has labels read later does not want each photo sent to the AI first. */
const readsLater = () => {
  try {
    return localStorage.getItem(LATER) === "1";
  } catch {
    return false;
  }
};
const setReadsLater = (on: boolean) => {
  try {
    localStorage.setItem(LATER, on ? "1" : "");
  } catch {
    // Private browsing: asked again next time.
  }
};

/** Photo of the label, check the details, tap the slots. */
export function AddSheet({
  cellar, hasAi, initialSlots, onClose, onAdded,
}: {
  cellar: Cellar;
  hasAi: boolean;
  /** Slots chosen before opening, for instance a group of identical bottles. */
  initialSlots: Slot[];
  onClose: () => void;
  /** The second value is a wine nobody looked up yet. */
  onAdded: (selection: Selection, fresh?: number) => Promise<void>;
}) {
  const { t } = useI18n();
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [draft, setDraft] = useState<LabelDraft | null>(null);
  const [byHand, setByHand] = useState(false);
  const [existing, setExisting] = useState<number | null>(null);
  /** A look-alike the user said is another wine. */
  const [notSame, setNotSame] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slots, setSlots] = useState<Slot[]>(initialSlots);
  const [loose, setLoose] = useState(cellar.racks.length ? 0 : 1);
  const previews = useMemo(() => photos.map((p) => URL.createObjectURL(p)), [photos]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  async function takePhoto(photo: Blob) {
    const all = [...photos, photo].slice(-3);
    setPhotos(all);
    setError("");
    // Without a signal, the photo is simply kept.
    if (hasAi && !readsLater() && api.reachable()) await read(all);
  }

  async function read(all: Blob[]) {
    setBusy(true);
    setError("");
    try {
      setDraft(await api.readLabel(all));
    } catch (e) {
      setError(errorText(t, e, "label"));
    } finally {
      setBusy(false);
    }
  }

  async function save(wine: WineIn) {
    setBusy(true);
    setError("");
    const key = (w: { producer: string; name: string; vintage: number | null; colour: string }) =>
      [w.producer, w.name, w.vintage, w.colour].join("|").toLowerCase();
    // More bottles of a wine we already have join it instead of duplicating it.
    const known = cellar.wines.find((w) => key(w) === key(wine));
    let created: number | null = null;
    try {
      const { id } = known ?? (await api.createWine(wine));
      if (!known) created = id;
      const bottles = await api.addBottles(id, slots, loose);
      created = null;
      // The bottle is safely in. A photo that fails can be retaken later.
      // The first photo is the front label.
      if (photos[0] && !known?.photo_ids.length)
        await api.addPhoto({ wine_id: id }, photos[0], draft?.quad).catch(() => undefined);
      await onAdded({ bottleId: bottles[0].id, slot: slots[0] ?? null }, known ? undefined : id);
    } catch (e) {
      if (created !== null) await api.deleteWine(created).catch(() => undefined);
      setError(errorText(t, e));
      setBusy(false);
    }
  }

  /** Nothing to fill in: the photos wait for Claude. */
  async function saveForLater() {
    setBusy(true);
    setError("");
    try {
      const bottles = await api.addReading(photos, slots, loose);
      if (hasAi) setReadsLater(true);
      await onAdded({ bottleId: bottles[0].id, slot: slots[0] ?? null });
    } catch (e) {
      setError(errorText(t, e));
      setBusy(false);
    }
  }

  /** Same wine as one already entered: no photo, no form. */
  async function saveExisting(id: number) {
    setBusy(true);
    setError("");
    try {
      const bottles = await api.addBottles(id, slots, loose);
      if (photos[0] && !cellar.wines.find((w) => w.id === id)?.photo_ids.length)
        await api.addPhoto({ wine_id: id }, photos[0], draft?.quad).catch(() => undefined);
      await onAdded({ bottleId: bottles[0].id, slot: slots[0] ?? null });
    } catch (e) {
      setError(errorText(t, e));
      setBusy(false);
    }
  }

  const picker = (
    <fieldset>
      <legend>{t.where}</legend>
      {cellar.racks.length > 0 && (
        <p className="hint">{cellar.bottles.some(isUnknown) ? t.whereHintKnown : t.whereHint}</p>
      )}
      <SlotPicker
        cellar={cellar}
        allowUnidentified
        value={slots}
        onToggle={(s) => setSlots((all) => toggleSlot(all, s))}
        onArea={(area) => setSlots((all) => [...all, ...area.filter((s) => !all.some((o) => sameSlot(o, s)))])}
      />
      {slots.length > 1 && (
        <button type="button" className="quiet" onClick={() => setSlots([])}>{t.clearSlots(slots.length)}</button>
      )}
      <NumberField label={t.unplacedCount} value={loose} min={0} max={200} step={1} onChange={(v) => setLoose(v ?? 0)} />
    </fieldset>
  );
  const count = slots.length + loose;
  const spot = cellar.racks.find((r) => r.id === initialSlots[0]?.rack_id);
  const twin = draft && cellar.wines.find((w) => !notSame.includes(w.id) && mayBeSame(w, draft.wine));
  const showForm = existing === null && (byHand || draft);
  const undecided = photos.length > 0 && !showForm && !busy && existing === null;
  return (
    <Sheet title={draft ? t.check : t.add} onClose={onClose} tall>
      {initialSlots.length === 1 && spot && (
        <p className="where">{t.slotName(spot.name, initialSlots[0].row + 1, initialSlots[0].col + 1)}</p>
      )}
      {initialSlots.length > 1 && <p className="where">{t.forGroup(slots.length)}</p>}
      {!photos.length && !showForm && cellar.wines.length > 0 && (
        <Field label={t.sameWine}>
          <select value={existing ?? ""} onChange={(e) => setExisting(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t.newWine}</option>
            {[...cellar.wines].reverse().map((w) => (
              <option key={w.id} value={w.id}>{[wineTitle(w), wineSubtitle(w)].filter(Boolean).join(", ")}</option>
            ))}
          </select>
        </Field>
      )}
      {existing !== null && (
        <>
          {picker}
          {error && <Message>{error}</Message>}
          <button className="primary" disabled={busy || count === 0} onClick={() => saveExisting(existing)}>
            {t.addBottles(count)}
          </button>
        </>
      )}
      {previews.length > 0 && (
        <div className="shots">{previews.map((url) => <img key={url} src={url} alt={t.labelPhoto} />)}</div>
      )}
      {!busy && existing === null && photos.length < 3 && (
        <PhotoButton className={photos.length ? "" : "primary"} onPhoto={takePhoto} onError={() => setError(t.errOther)}>
          {photos.length ? t.addBack : t.scanLabel}
        </PhotoButton>
      )}
      {!photos.length && !showForm && existing === null && <p className="hint">{hasAi ? t.scanHint : t.noAi}</p>}
      {busy && !showForm && <p className="hint" role="status">{t.reading}</p>}
      {undecided && (
        <>
          {!initialSlots.length && picker}
          <button className="primary" disabled={count === 0} onClick={saveForLater}>{t.readLater(count)}</button>
          <p className="hint">{t.readLaterHint}</p>
          {hasAi && (
            <button onClick={() => {
              setReadsLater(false);
              read(photos);
            }}>{t.readNow}</button>
          )}
        </>
      )}
      {!showForm && !busy && existing === null && <button onClick={() => setByHand(true)}>{t.fillByHand}</button>}
      {twin && existing === null && !busy && (
        <div className="message">
          <p>{t.alreadyHave([wineTitle(twin), wineSubtitle(twin)].filter(Boolean).join(", "))}</p>
          <div className="actions">
            <button type="button" onClick={() => setExisting(twin.id)}>{t.sameYes}</button>
            <button type="button" onClick={() => setNotSame((all) => [...all, twin.id])}>{t.sameNo}</button>
          </div>
        </div>
      )}
      {draft?.confidence === "low" && <Message>{t.lowConfidence}</Message>}
      {error && !showForm && existing === null && <Message>{error}</Message>}
      {showForm && (
        <WineForm
          // A new reading replaces what the form shows.
          key={draft ? JSON.stringify(draft.wine) : "hand"}
          initial={draft?.wine ?? emptyWine}
          suggested={draft?.window ?? null}
          submit={t.addBottles(count)}
          busy={busy || count === 0}
          onSubmit={save}
        >
          {picker}
          {error && <Message>{error}</Message>}
        </WineForm>
      )}
    </Sheet>
  );
}
