import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { closest } from "../lib/kin";
import { originOf } from "../lib/origin";
import type { Cellar, Dish, Wine } from "../types";
import { Discover } from "./Discover";
import { WineRows } from "./WineRows";

/** What to eat with a wine, and what else to open when it is gone. */
export function Around({ cellar, wine, canSearch, onMap, onDish, onOther }: {
  cellar: Cellar;
  wine: Wine;
  canSearch: boolean;
  onMap: () => void;
  onDish: (dish: string) => void;
  onOther: (bottleId: number) => void;
}) {
  const { t, lang } = useI18n();
  const [dishes, setDishes] = useState<Dish[]>([]);
  useEffect(() => {
    let current = true;
    // Without the server, the rest of the sheet is still useful.
    api.dishesFor(wine.id).then((found) => current && setDishes(found), () => undefined);
    return () => {
      current = false;
    };
  }, [wine.id]);
  const near = useMemo(() => closest(cellar, wine), [cellar, wine]);
  return (
    <>
      {dishes.length > 0 && (
        <>
          <h3>{t.withIt}</h3>
          <div className="choices">
            {dishes.map((dish) => (
              <button key={dish.en} className={dish.classic ? "classic" : ""} onClick={() => onDish(dish[lang])}>{dish[lang]}</button>
            ))}
          </div>
        </>
      )}
      {near.length > 0 && (
        <>
          <h3>{t.closeTo}</h3>
          <WineRows cellar={cellar} wines={near.map((n) => n.wine)} right={(w) => t[`link_${near.find((n) => n.wine === w)!.link}`]} onOpen={onOther} />
        </>
      )}
      <Discover key={wine.id} wine={wine} canSearch={canSearch} />
      {originOf(wine) && <button onClick={onMap}>{t.onMap}</button>}
    </>
  );
}
