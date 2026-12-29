import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText, euros, useI18n } from "../i18n";
import { type Cellar, type Colour, COLOURS, type Recommendation, type RecommendIn, type Suggestion } from "../types";
import { Choices, LifeLine, Message, StatusTag, wineSubtitle, wineTitle } from "./ui";

const BUDGETS = [10, 20, 40, 80];
/** More rings than this and the camera view stops being helpful. */
const SHOWN = 4;

export function ChooseView({
  cellar, keepAbove, onOpen, onShow,
}: {
  cellar: Cellar;
  keepAbove: number;
  onOpen: (bottleId: number) => void;
  onShow: (bottleIds: number[], where: "cellar" | "camera") => void;
}) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState<RecommendIn>({ dish: "", colours: [], max_price: null, occasion: "everyday" });
  const [result, setResult] = useState<Recommendation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const answer = await api.recommend(query);
        if (current) {
          setResult(answer);
          setError("");
        }
      } catch (e) {
        if (current) setError(errorText(t, e));
      }
    }, 450);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, cellar, t]);

  const wines = new Map(cellar.wines.map((w) => [w.id, w]));
  const bottles = new Map(cellar.bottles.map((b) => [b.id, b]));
  const racks = new Map(cellar.racks.map((r) => [r.id, r]));
  const toggleColour = (c: Colour | null) =>
    setQuery((q) => ({
      ...q,
      colours: c === null ? [] : q.colours.includes(c) ? q.colours.filter((x) => x !== c) : [...q.colours, c],
    }));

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

  const labels = result && (lang === "fr" ? result.dish_labels_fr : result.dish_labels_en);
  // One bottle of each of the best wines, not every bottle of the first one.
  const top = (result?.suggestions ?? [])
    .map((s) => s.bottle_ids.find((id) => bottles.get(id)?.rack_id != null))
    .filter((id) => id !== undefined)
    .slice(0, SHOWN);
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
          onChange={(e) => setQuery({ ...query, dish: e.target.value })}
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
        onChange={(max_price) => setQuery({ ...query, max_price })}
      />
      <Choices
        label={t.occasion}
        options={[{ value: "everyday" as const, label: t.everyday }, { value: "special" as const, label: t.special }]}
        value={query.occasion}
        onChange={(occasion) => setQuery({ ...query, occasion })}
      />
      {error && <Message>{error}</Message>}
      {result && (
        <section aria-live="polite">
          {result.dish_understood === false && <p className="hint">{t.dishUnknown}</p>}
          <h2>{labels?.length ? t.forDish(labels.join(", ")) : t.toDrinkFirst}</h2>
          {result.dish_source === "ai" && <p className="hint">{t.aiDish}</p>}
          {top.length > 0 && (
            <div className="actions">
              <button className="primary" onClick={() => onShow(top, "camera")}>{t.findCamera}</button>
              <button onClick={() => onShow(top, "cellar")}>{t.showIn3d}</button>
            </div>
          )}
          {result.suggestions.length ? <ol className="suggestions">{result.suggestions.map((s) => row(s))}</ol> : <p>{t.noMatch}</p>}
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
