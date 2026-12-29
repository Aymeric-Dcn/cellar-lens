import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import type { Cellar, LabelDraft, Slot, WineIn } from "../types";
import type { Selection } from "./CellarView";
import { PhotoButton } from "./PhotoButton";
import { sameSlot, SlotPicker } from "./SlotPicker";
import { Message, NumberField, Sheet } from "./ui";
import { emptyWine, WineForm } from "./WineForm";

/** Photo of the label, check the details, tap the slots. */
export function AddSheet({
  cellar, hasAi, slot, onClose, onAdded,
}: {
  cellar: Cellar;
  hasAi: boolean;
  slot: Slot | null;
  onClose: () => void;
  onAdded: (selection: Selection) => Promise<void>;
}) {
  const { t } = useI18n();
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [draft, setDraft] = useState<LabelDraft | null>(null);
  const [byHand, setByHand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slots, setSlots] = useState<Slot[]>(slot ? [slot] : []);
  const [loose, setLoose] = useState(cellar.racks.length ? 0 : 1);
  const previews = useMemo(() => photos.map((p) => URL.createObjectURL(p)), [photos]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  async function takePhoto(photo: Blob) {
    const all = [...photos, photo].slice(-3);
    setPhotos(all);
    setError("");
    if (!hasAi) return;
    setBusy(true);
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
      if (photos[0] && !known?.photo_ids.length)
        await api.addPhoto({ wine_id: id }, photos[0]).catch(() => undefined);
      await onAdded({ bottleId: bottles[0].id, slot: slots[0] ?? null });
    } catch (e) {
      if (created !== null) await api.deleteWine(created).catch(() => undefined);
      setError(errorText(t, e));
      setBusy(false);
    }
  }

  const count = slots.length + loose;
  const showForm = byHand || draft || (photos.length > 0 && !hasAi);
  return (
    <Sheet title={draft ? t.check : t.add} onClose={onClose} tall>
      {previews.length > 0 && (
        <div className="shots">{previews.map((url) => <img key={url} src={url} alt={t.labelPhoto} />)}</div>
      )}
      {!busy && photos.length < 3 && (
        <PhotoButton className={photos.length ? "" : "primary"} onPhoto={takePhoto} onError={() => setError(t.errOther)}>
          {photos.length ? t.addBack : t.scanLabel}
        </PhotoButton>
      )}
      {!photos.length && !showForm && <p className="hint">{hasAi ? t.scanHint : t.noAi}</p>}
      {busy && !showForm && <p className="hint" role="status">{t.reading}</p>}
      {!showForm && !busy && <button onClick={() => setByHand(true)}>{t.fillByHand}</button>}
      {draft?.confidence === "low" && <Message>{t.lowConfidence}</Message>}
      {error && !showForm && <Message>{error}</Message>}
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
          <fieldset>
            <legend>{t.where}</legend>
            {cellar.racks.length > 0 && <p className="hint">{cellar.bottles.some((b) => b.wine_id === null) ? t.whereHintKnown : t.whereHint}</p>}
            <SlotPicker
              cellar={cellar}
              allowUnidentified
              value={slots}
              onToggle={(s) =>
                setSlots((all) => (all.some((o) => sameSlot(o, s)) ? all.filter((o) => !sameSlot(o, s)) : [...all, s]))
              }
            />
            <NumberField label={t.unplacedCount} value={loose} min={0} max={200} step={1} onChange={(v) => setLoose(v ?? 0)} />
          </fieldset>
          {error && <Message>{error}</Message>}
        </WineForm>
      )}
    </Sheet>
  );
}
