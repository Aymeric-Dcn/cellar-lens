import { type ReactNode, useState } from "react";
import { api } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import type { Bottle, Cellar, Slot, Wine, WineIn } from "../types";
import { LabelCrop } from "./LabelCrop";
import { PhotoButton } from "./PhotoButton";
import { sameSlot, SlotPicker, toggleSlot } from "./SlotPicker";
import { Choices, Field, LifeLine, Message, NumberField, Sheet, StatusTag, wineSubtitle, wineTitle } from "./ui";
import { stockOf } from "../lib/stock";
import { TastingNote } from "./TastingNote";
import { Around } from "./Around";
import { WineForm } from "./WineForm";

type Mode = "view" | "crop" | "open" | "move" | "edit" | "more";

export function BottleSheet({
  cellar, bottle, wine, onClose, onChanged, onHeight, canValue, hasAi, filling, left, onNext, onLocate, onMap, onDish, onOther, onDrunk,
}: {
  cellar: Cellar;
  bottle: Bottle;
  wine: Wine;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onHeight?: (pixels: number) => void;
  canValue: boolean;
  hasAi: boolean;
  /** A full bottle was just taken out. */
  onDrunk: () => void;
  /** Its price and grapes are being looked up. */
  filling?: boolean;
  /** Right after identifying: how many are left, and where to go next. */
  left?: number;
  onNext?: () => void;
  /** Goes to this bottle in the 3D cellar. Missing when we are there already. */
  onLocate?: () => void;
  onMap: () => void;
  /** Which other bottles suit this dish? */
  onDish: (dish: string) => void;
  onOther: (bottleId: number) => void;
}) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<Mode>("view");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rack = cellar.racks.find((r) => r.id === bottle.rack_id);

  const stock = stockOf(cellar).get(wine.id)!;

  async function run(action: () => Promise<unknown>, then?: () => void) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onChanged();
      setMode("view");
      then?.();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  }

  const views: Record<Mode, () => ReactNode> = {
    view: () => (
      <>
        {onNext && <button className="primary" onClick={onNext}>{t.nextToIdentify(left ?? 0)}</button>}
        {onLocate && rack && !bottle.opened_at && <button className="primary" onClick={onLocate}>{t.locate}</button>}
        <div className="facts">
          <StatusTag status={wine.status} />
          <span>{t[wine.colour]}</span>
          {wine.price !== null && <span>{wine.value_low === null ? euros(lang, wine.price) : t.paid(euros(lang, wine.price))}</span>}
          {bottle.empty && <span>{t.emptyBottle}</span>}
        </div>
        {wine.value_low !== null && wine.value_high !== null && (
          <p>
            <strong>
              {t.worthNow(
                wine.value_low === wine.value_high
                  ? euros(lang, wine.value_low)
                  : t.range(euros(lang, wine.value_low), euros(lang, wine.value_high)),
              )}
            </strong>{" "}
            <small>
              ({new Date(`${wine.value_at}Z`).toLocaleDateString(lang)})
              {wine.value_sources.length === 0 && ` ${t.roughValue}`}
              {wine.value_sources.map(({ url, title }) => (
                <a key={url} className="source" href={url} target="_blank" rel="noreferrer">{title}</a>
              ))}
            </small>
          </p>
        )}
        <p className="stock">
          <span>{stock.left ? t.leftCount(stock.left) : t.noneLeft}{stock.level && stock.level !== "single" && <strong>, {t.nearlyOut}</strong>}</span>
          <button className="quiet" disabled={busy} onClick={() => run(() => api.setShopping(wine.id, !wine.to_buy))}>{wine.to_buy ? t.offList : t.addToListLong}</button>
        </p>
        {filling && <p className="hint" role="status">{t.filling}</p>}
        <LifeLine years={wine} status={wine.status} year={cellar.year} />
        <p>
          {t.drinkBetween(wine.drink_from, wine.drink_to)}, {t.best(wine.peak_from, wine.peak_to)}.{" "}
          <small>{t[`source_${wine.window_source}`]}.</small>
        </p>
        <div className="photos">
          <PhotoFrame label={t.labelPhoto} ids={wine.photo_ids} owner={{ wine_id: wine.id }} run={run} busy={busy} label3d={wine.label} onCrop={() => setMode("crop")} />
          <PhotoFrame label={t.placePhoto} ids={bottle.photo_ids} owner={{ bottle_id: bottle.id }} run={run} busy={busy} />
        </div>
        <p className="where">
          {rack ? t.slotName(rack.name, bottle.row! + 1, bottle.col! + 1) : bottle.opened_at ? t.opened : t.unplaced}
        </p>
        {wine.grapes.length > 0 && <p className="hint">{wine.grapes.join(", ")}</p>}
        {wine.notes && <p className="notes">{wine.notes}</p>}
        {bottle.opened_at ? (
          <>
            {bottle.rating && <p>{t.rating}: {bottle.rating}/5</p>}
            {bottle.tasting_note && <p className="notes">{bottle.tasting_note}</p>}
            <button disabled={busy} onClick={() => run(() => api.restoreBottle(bottle.id))}>{t.undo}</button>
          </>
        ) : (
          <>
            {!bottle.empty && <button className={onLocate ? "" : "primary"} onClick={() => setMode("open")}>{t.open}</button>}
            <div className="actions">
              {cellar.racks.length > 0 && <button onClick={() => setMode("move")}>{rack ? t.move : t.place}</button>}
              <button onClick={() => setMode("more")}>{t.addMore}</button>
              <button onClick={() => setMode("edit")}>{t.edit}</button>
              {canValue && (
                <button disabled={busy || filling} onClick={() => run(() => api.valueWine(wine.id))}>
                  {busy ? t.valuing(1, 1) : wine.value_low === null ? t.valueOne : t.valueAgain}
                </button>
              )}
              <button disabled={busy} onClick={() => run(() => api.markEmpty([bottle.id], !bottle.empty))}>
                {bottle.empty ? t.markFull : t.markEmpty(1)}
              </button>
              {bottle.empty && <button disabled={busy} onClick={() => run(() => api.openBottle(bottle.id), onClose)}>{t.throwAway}</button>}
            </div>
            {bottle.empty && <p className="hint">{t.thrownHint}</p>}
          </>
        )}
        <TastingNote wine={wine} year={cellar.year} hasAi={hasAi} />
        <Around cellar={cellar} wine={wine} canSearch={canValue} onMap={onMap} onDish={onDish} onOther={onOther} />
      </>
    ),
    crop: () => (
      <LabelCrop
        photoId={wine.label?.photo_id ?? wine.photo_ids.at(-1)!}
        initial={wine.label?.quad ?? null}
        busy={busy}
        onSave={(quad) => run(() => api.cutLabel(wine.label?.photo_id ?? wine.photo_ids.at(-1)!, quad))}
      />
    ),
    open: () => <OpenForm busy={busy} kept={rack !== undefined} onSave={(rating, note, keep) => run(() => api.openBottle(bottle.id, rating, note, keep), () => {
      onClose();
      onDrunk();
    })} />,
    move: () => (
      <>
        <SlotPicker
          cellar={cellar}
          allowTaken
          value={rack ? [{ rack_id: rack.id, row: bottle.row!, col: bottle.col! }] : []}
          onToggle={(slot) => !busy && run(() => api.moveBottle(bottle.id, slot))}
        />
        {rack && <button disabled={busy} onClick={() => run(() => api.moveBottle(bottle.id, null))}>{t.unplaced}</button>}
      </>
    ),
    more: () => <MoreBottles cellar={cellar} busy={busy} onSave={(slots, loose) => run(() => api.addBottles(wine.id, slots, loose))} />,
    edit: () => (
      <WineForm
        initial={editable(wine)}
        suggested={wine}
        submit={t.save}
        busy={busy}
        onSubmit={(body) => run(() => api.updateWine(wine.id, body))}
      >
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => confirm(t.deleteWineAsk) && run(() => api.deleteWine(wine.id), onClose)}
        >
          {t.deleteWine}
        </button>
      </WineForm>
    ),
  };

  return (
    <Sheet title={wineTitle(wine)} onClose={onClose} onHeight={onHeight} tall={mode === "edit" || mode === "crop"}>
      <p className="subtitle">{wineSubtitle(wine)}</p>
      {views[mode]()}
      {error && <Message>{error}</Message>}
      {mode !== "view" && <button className="quiet" onClick={() => setMode("view")}>{t.back}</button>}
    </Sheet>
  );
}

export function editable(wine: Wine): WineIn {
  const { producer, name, appellation, region, country, vintage, colour, grapes, price, notes } = wine;
  const { drink_from, peak_from, peak_to, drink_to } = wine;
  // The AI's estimate cannot be worked out again from the form, so it is kept as years.
  const keep = wine.window_source === "manual" || wine.window_source === "ai";
  const window = keep ? { drink_from, peak_from, peak_to, drink_to } : null;
  return { producer, name, appellation, region, country, vintage, colour, grapes, price, notes, window };
}

function PhotoFrame({
  label, ids, owner, run, busy, label3d, onCrop,
}: {
  label: string;
  ids: number[];
  owner: { wine_id: number } | { bottle_id: number };
  run: (action: () => Promise<unknown>) => void;
  busy: boolean;
  label3d?: Wine["label"];
  onCrop?: () => void;
}) {
  const { t } = useI18n();
  const id = label3d?.photo_id ?? ids.at(-1);
  /** A new label photo is cut out at once. If the AI misses it, the corners can be set by hand. */
  const add = async (photo: Blob) => {
    const added = await api.addPhoto(owner, photo);
    if ("wine_id" in owner) await api.cutLabel(added.id, null).catch(() => undefined);
  };
  return (
    <figure>
      <figcaption>{label}</figcaption>
      {id === undefined ? (
        <PhotoButton className="photo-empty" disabled={busy} onPhoto={(p) => run(() => add(p))} onError={(e) => run(() => Promise.reject(e))}>
          {t.takePhoto}
        </PhotoButton>
      ) : (
        <>
          <a href={api.photoUrl(id)} target="_blank" rel="noreferrer"><img className={label3d ? "cut" : ""} src={label3d ? api.labelUrl(label3d) : api.photoUrl(id)} alt={label} /></a>
          {onCrop && <button className="quiet" disabled={busy} onClick={onCrop}>{t.adjustLabel}</button>}
          <button className="quiet" disabled={busy} onClick={() => run(() => api.deletePhoto(id))}>{t.removePhoto}</button>
        </>
      )}
    </figure>
  );
}

function OpenForm({ busy, kept, onSave }: {
  busy: boolean;
  /** It has a slot, so its empty bottle can stay there. */
  kept: boolean;
  onSave: (rating: number | null, note: string, keep: boolean) => void;
}) {
  const { t } = useI18n();
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <>
      <h3>{t.openAsk}</h3>
      <div className="field">
        <span>{t.rating}</span>
        <Choices
          label={t.rating}
          options={[1, 2, 3, 4, 5].map((n) => ({ value: n as number | null, label: String(n) }))}
          value={rating}
          onChange={(n) => setRating(n === rating ? null : n)}
        />
      </div>
      <Field label={t.tasting}>
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button className="primary" disabled={busy} onClick={() => onSave(rating, note, false)}>{t.confirmOpen}</button>
      {kept && <button disabled={busy} onClick={() => onSave(rating, note, true)}>{t.keepEmpty}</button>}
    </>
  );
}

function MoreBottles({ cellar, busy, onSave }: { cellar: Cellar; busy: boolean; onSave: (slots: Slot[], loose: number) => void }) {
  const { t } = useI18n();
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loose, setLoose] = useState(0);
  const count = slots.length + loose;
  return (
    <>
      <p className="hint">{t.whereHint}</p>
      <SlotPicker
        cellar={cellar}
        allowUnidentified
        value={slots}
        onToggle={(s) => setSlots((all) => toggleSlot(all, s))}
        onArea={(area) => setSlots((all) => [...all, ...area.filter((s) => !all.some((o) => sameSlot(o, s)))])}
      />
      <NumberField label={t.unplacedCount} value={loose} min={0} max={200} step={1} onChange={(v) => setLoose(v ?? 0)} />
      <button className="primary" disabled={busy || !count} onClick={() => onSave(slots, loose)}>{t.addBottles(count)}</button>
    </>
  );
}

/** A bottle seen in the rack whose label nobody has read yet. */
export function UnknownBottleSheet({
  cellar, bottle, group, whole, onWhole, onPick, onClose, onChanged, onIdentify, onHeight, left, onNext,
}: {
  cellar: Cellar;
  bottle: Bottle;
  /** Bottles that look the same around this one, itself included. */
  group: Bottle[];
  whole: boolean;
  onWhole: (whole: boolean) => void;
  /** Choose the bottles of the group by hand. */
  onPick: () => void;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onIdentify: () => void;
  /** Right after a photo: how many are left, and where to go next. */
  left: number;
  onNext?: () => void;
  onHeight?: (pixels: number) => void;
}) {
  const { t } = useI18n();
  const marked = whole && group.length ? group : [bottle];
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const rack = cellar.racks.find((r) => r.id === bottle.rack_id);
  const run = (action: () => Promise<unknown>) =>
    action().then(onChanged).then(onClose, (e) => setError(errorText(t, e)));
  return (
    <Sheet title={bottle.empty ? t.emptyBottle : bottle.reading_id ? t.photoTaken : t.unknownBottle} onClose={onClose} onHeight={onHeight}>
      <p className="where">{rack ? t.slotName(rack.name, bottle.row! + 1, bottle.col! + 1) : t.unplaced}</p>
      {moving ? (
        <SlotPicker
          cellar={cellar}
          allowTaken
          value={rack ? [{ rack_id: rack.id, row: bottle.row!, col: bottle.col! }] : []}
          onToggle={(slot) => run(() => api.moveBottle(bottle.id, slot))}
        />
      ) : (
        <>
          {group.length > 1 && (
            <Choices
              label={t.identify}
              options={[{ value: true as boolean, label: t.wholeGroup(group.length) }, { value: false as boolean, label: t.onlyThis }]}
              value={whole}
              onChange={onWhole}
            />
          )}
          {bottle.reading_id ? (
            <>
              <div className="shots"><img src={api.readingUrl(bottle.reading_id)} alt={t.labelPhoto} /></div>
              <p className="hint">{t.photoTakenHint}</p>
              {onNext && <button className="primary" onClick={onNext}>{t.nextToIdentify(left)}</button>}
              <button onClick={onIdentify}>{t.retake}</button>
            </>
          ) : (
            <>
              <p className="hint">{bottle.empty ? t.emptyHint2 : group.length > 1 ? t.groupHint : t.unknownHint}</p>
              <button className="primary" onClick={onIdentify}>{bottle.empty ? t.addLabel : t.identifyCount(marked.length)}</button>
            </>
          )}
          <div className="actions">
            {!bottle.empty && !bottle.reading_id && rack && <button onClick={onPick}>{group.length > 1 ? t.pickEdit : t.pick}</button>}
            <button onClick={() => setMoving(true)}>{t.move}</button>
            <button onClick={() => run(() => api.markEmpty(marked.map((b) => b.id), !bottle.empty))}>
              {bottle.empty ? t.markFull : t.markEmpty(marked.length)}
            </button>
            <button className="danger" onClick={() => run(() => api.deleteBottle(bottle.id))}>{t.notThere}</button>
          </div>
        </>
      )}
      {error && <Message>{error}</Message>}
    </Sheet>
  );
}
