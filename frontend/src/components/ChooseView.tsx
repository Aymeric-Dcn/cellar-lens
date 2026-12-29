import { useState } from "react";
import { euros, useI18n } from "../i18n";
import { type Cellar, type Colour, COLOURS, type Recommendation, type RecommendIn, type Suggestion } from "../types";
import { Choices, LifeLine, Message, StatusTag, wineSubtitle, wineTitle } from "./ui";

const BUDGETS = [10, 20, 40, 80];

export function ChooseView({
  cellar, query, onQuery, onReset, result, error, keepAbove, onOpen, onShow,
}: {
  cellar: Cellar;
  query: RecommendIn;
  onQuery: (query: RecommendIn) => void;
  /** Missing when there is nothing to undo. */
  onReset?: () => void;
  result: Recommendation | null;
  error: string;
  keepAbove: number;
  onOpen: (bottleId: number) => void;
  /** The best ones, in the 3D view or through the camera. */
  onShow: (where: "cellar" | "camera") => void;
}) {
  const { t, lang } = useI18n();
  const [showPast, setShowPast] = useState(false);
  const wines = new Map(cellar.wines.map((w) => [w.id, w]));
  const bottles = new Map(cellar.bottles.map((b) => [b.id, b]));
  const racks = new Map(cellar.racks.map((r) => [r.id, r]));
  const toggleColour = (c: Colour | null) =>
    onQuery({
      ...query,
      colours: c === null ? [] : query.colours.includes(c) ? query.colours.filter((x) => x !== c) : [...query.colours, c],
    });

  const row = (s: Suggestion, held = false) => {
    const wine = wines.get(s.wine_id);
    const places = s.bottle_ids.map((id) => bottles.get(id)).filter((b) => !!b);
    if (!wine || !places.length) return null;
    const bottle = places.find((b) => b.rack_id !== null) ?? places[0];
    const rack = bottle.rack_id === null ? null : racks.get(bottle.rack_id);
    const match = s.reasons.find((r) => r.endsWith("_pairing")) as "good_pairing" | undefined;
    return (
      <li key={s.wine_id}>
        <button className="suggestion" onClick={() => onOpen(bottle.id)}>
          <span className={`dot wine-${wine.colour}`} aria-label={t[wine.colour]} />
          <span className="suggestion-name">
            <strong>{wineTitle(wine)}</strong>
            <span>{wineSubtitle(wine)}</span>
          </span>
          <span className="suggestion-price">{wine.worth === null ? "" : euros(lang, Math.round(wine.worth))}</span>
          <span className="suggestion-why">
            {match && <span>{t[match]}</span>}
            <StatusTag status={s.status} />
          </span>
          <LifeLine years={wine} status={s.status} year={cellar.year} />
          <span className="suggestion-place">
            {held && s.status === "drink_soon" ? `${t.heldUrgent}. ` : ""}
            {rack ? t.slotName(rack.name, bottle.row! + 1, bottle.col! + 1) : t.unplaced}
            {places.length > 1 && ` (${t.bottleCount(places.length)})`}
          </span>
        </button>
      </li>
    );
  };

  const all = result?.suggestions ?? [];
  const kept = all.filter((s) => s.status !== "past");
  // With nothing else to offer, there is no point in hiding them.
  const [fresh, past] = kept.length ? [kept, all.filter((s) => s.status === "past")] : [all, []];
  const labels = result && (lang === "fr" ? result.dish_labels_fr : result.dish_labels_en);
  return (
    <main className="page">
      <label className="ask">
        <h1>{t.whatEat}</h1>
        <input
          type="search"
          value={query.dish}
          placeholder={t.dishPlaceholder}
          maxLength={200}
          enterKeyHint="search"
          onChange={(e) => onQuery({ ...query, dish: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </label>
      <Choices
        label={t.colour}
        options={[{ value: null as Colour | null, label: t.any }, ...COLOURS.map((c) => ({ value: c as Colour | null, label: t[c] }))]}
        value={query.colours.length ? query.colours : null}
        onChange={toggleColour}
      />
      <Choices
        label={t.budget}
        options={[{ value: null as number | null, label: t.anyPrice }, ...BUDGETS.map((n) => ({ value: n as number | null, label: t.upTo(n) }))]}
        value={query.max_price}
        onChange={(max_price) => onQuery({ ...query, max_price })}
      />
      <Choices
        label={t.occasion}
        options={[{ value: "everyday" as const, label: t.everyday }, { value: "special" as const, label: t.special }]}
        value={query.occasion}
        onChange={(occasion) => onQuery({ ...query, occasion })}
      />
      {onReset && <button onClick={onReset}>{t.startOver}</button>}
      {error && <Message>{error}</Message>}
      {result && (
        <section aria-live="polite">
          {result.dish_understood === false && <p className="hint">{t.dishUnknown}</p>}
          <h2>{labels?.length ? t.forDish(labels.join(", ")) : t.toDrinkFirst}</h2>
          {result.dish_source === "ai" && <p className="hint">{t.aiDish}</p>}
          {result.suggestions.some((x) => x.bottle_ids.some((id) => bottles.get(id)?.rack_id != null)) && (
            <div className="actions">
              <button className="primary" onClick={() => onShow("camera")}>{t.findCamera}</button>
              <button onClick={() => onShow("cellar")}>{t.showIn3d}</button>
            </div>
          )}
          {result.suggestions.length ? <ol className="suggestions">{fresh.map((s) => row(s))}</ol> : <p>{t.noMatch}</p>}
          {past.length > 0 && (
            <>
              <button onClick={() => setShowPast(!showPast)} aria-expanded={showPast}>{showPast ? t.hidePast : t.pastCount(past.length)}</button>
              {showPast && <p className="hint">{t.pastHint}</p>}
              {showPast && <ol className="suggestions">{past.map((s) => row(s))}</ol>}
            </>
          )}
          <p className="hint">
            {[result.over_budget && t.overBudget(result.over_budget), result.too_young && t.tooYoung(result.too_young)].filter(Boolean).join(", ")}
          </p>
          {result.held_back.length > 0 && (
            <>
              <h2>{t.heldBack}</h2>
              <p className="hint">{t.heldBackHint(keepAbove)}</p>
              <ol className="suggestions">{result.held_back.map((s) => row(s, true))}</ol>
            </>
          )}
        </section>
      )}
    </main>
  );
}
