import { useI18n } from "../i18n";
import type { Cellar, Wine } from "../types";
import { wineSubtitle, wineTitle } from "./ui";

/** Wines to tap, each with a word on the right. Opens the bottle that has a place, if one has. */
export function WineRows({ cellar, wines, right, onOpen }: {
  cellar: Cellar;
  wines: Wine[];
  right: (wine: Wine) => string;
  onOpen: (bottleId: number) => void;
}) {
  const { t } = useI18n();
  return (
    <ul className="suggestions">
      {wines.map((wine) => {
        const mine = cellar.bottles.filter((b) => b.wine_id === wine.id && !b.opened_at && !b.empty);
        const bottle = mine.find((b) => b.rack_id !== null) ?? mine[0];
        return (
          <li key={wine.id}>
            <button className="suggestion" disabled={!bottle} onClick={() => onOpen(bottle.id)}>
              <span className={`dot wine-${wine.colour}`} aria-label={t[wine.colour]} />
              <span className="suggestion-name">
                <strong>{wineTitle(wine)}</strong>
                <span>{wineSubtitle(wine)}</span>
              </span>
              <span className="suggestion-price">{right(wine)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
