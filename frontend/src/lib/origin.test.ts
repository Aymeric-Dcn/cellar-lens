import { describe, expect, it } from "vitest";
import type { Bottle, Cellar, Wine } from "../types";
import { grapesOf } from "./grapes";
import { insights } from "./insights";
import { closest, kin } from "./kin";
import { kilometres, MAP, originOf, project } from "./origin";
import towns from "../atlas/places.json";

const from = (appellation: string, region = "", country = "France", name = "") => originOf({ appellation, region, country, name });

describe("originOf", () => {
  it.each([
    ["Saint-Émilion Grand Cru", "", "bordeaux", "Saint-Émilion"],
    ["Côtes du Rhône Villages", "", "rhone", "Côtes du Rhône Villages"],
    ["Champagne Premier Cru", "", "champagne", "Champagne"],
    ["Alsace Vendanges Tardives", "", "alsace", "Alsace"],
    ["Pays d'Oc", "", "languedoc-roussillon", "Pays d'Oc"],
    ["St Julien", "", "bordeaux", "Saint-Julien"],
    ["Vin de France", "Vallée du Rhône", "rhone", null],
    ["Passito di Pantelleria", "Sicile", "sicilia", "Pantelleria"],
    ["Amarone della Valpolicella Classico", "Vénétie", "veneto", "Valpolicella"],
    ["Rosso Puglia", "Pouilles", "puglia", "Puglia"],
  ])("finds %s", (appellation, region, area, place) => {
    expect(originOf({ appellation, region, country: "", name: "" })).toMatchObject({ area, place });
  });

  it("does not place what it does not know, or what comes from elsewhere", () => {
    expect(from("Vin de France")).toBeNull();
    expect(from("Rioja", "Rioja", "Spain")).toBeNull();
    expect(from("Condrieu", "", "France", "La Côte")?.place).toBe("Condrieu");
  });

  it("puts every town inside the frame, near its own area", () => {
    for (const [country, areas] of Object.entries(towns))
      for (const [area, names] of Object.entries(areas))
        for (const [name, at] of Object.entries(names as Record<string, number[]>)) {
          const map = MAP[country as "france" | "italy"];
          const { x, y } = project(country as "france", at as [number, number]);
          expect(x > 0 && x < 1000 && y > 0 && y < map.height, name).toBe(true);
          const [west, south, east, north] = map.areas[area].box;
          expect(at[1] > west - 0.15 && at[1] < east + 0.15 && at[0] > south - 0.15 && at[0] < north + 0.15, name).toBe(true);
        }
  });

  it("measures distances", () => {
    expect(kilometres([48.86, 2.35], [43.3, 5.37])).toBeCloseTo(661, -1);
  });
});

const wine = (id: number, more: Partial<Wine>) =>
  ({
    id, producer: "", name: "", appellation: "", region: "", country: "France", colour: "red", grapes: [], vintage: 2020,
    worth: null, peak_from: 2024, peak_to: 2027, drink_to: 2030, status: "peak", ...more,
  }) as Wine;
const cellar = {
  year: 2026,
  wines: [
    wine(1, { producer: "Perse", appellation: "Pauillac", grapes: ["Cabernet-Sauvignon", "Merlot"], worth: 100 }),
    wine(2, { appellation: "Pauillac", grapes: ["Merlot"], vintage: 1998, worth: 10 }),
    wine(3, { appellation: "Condrieu", grapes: ["Viognier"], colour: "white", drink_to: 2040, peak_from: 2027 }),
    wine(4, { appellation: "Médoc", grapes: ["Shiraz"] }),
    wine(5, { producer: "perse", appellation: "Champagne", grapes: [] }),
  ],
  bottles: [1, 1, 2, 3, 5, 4, 4].map((wine_id, id) => ({ id, wine_id, opened_at: null, empty: id > 4 }) as Bottle),
} as Cellar;
const [first] = cellar.wines;

describe("kin", () => {
  it("links wines by place, grape and producer, full bottles only", () => {
    expect(kin(cellar, first, "area").map((w) => w.id)).toEqual([2]);
    expect(kin(cellar, first, "grape").map((w) => w.id)).toEqual([2]);
    expect(kin(cellar, first, "producer").map((w) => w.id)).toEqual([5]);
  });

  it("puts the most alike first, with a reason", () => {
    expect(closest(cellar, first).map((k) => [k.wine.id, k.link])).toEqual([[2, "appellation"], [5, "producer"]]);
  });

  it("spells each grape one way", () => {
    expect(grapesOf({ grapes: ["cabernet franc", "Cabernet-Franc", "Shiraz", "Sauvignon", "Rolle"] })).toEqual([
      "Cabernet Franc", "Syrah", "Sauvignon Blanc", "Vermentino",
    ]);
  });
});

describe("insights", () => {
  const facts = insights(cellar);

  it("shares a bottle between the grapes of a blend", () => {
    expect(facts.grapes).toEqual([
      { name: "Merlot", bottles: 2 }, { name: "Cabernet Sauvignon", bottles: 1 }, { name: "Viognier", bottles: 1 },
    ]);
    expect(facts.rare).toEqual(["Viognier"]);
  });

  it("counts prices, vintages and the years ahead by bottle", () => {
    expect(facts.byPrice.map((c) => c.value)).toEqual([0, 1, 0, 0, 2]);
    expect([facts.byVintage.length, facts.byVintage[0]]).toEqual([23, { label: "1998", value: 1 }]);
    expect(facts.bestYear).toEqual({ label: "2027", value: 5 });
    expect([facts.total, facts.average]).toEqual([210, 70]);
    expect(facts.topShare).toBeCloseTo(100 / 210);
  });

  it("finds the extremes", () => {
    expect([facts.oldest?.id, facts.keeper?.id, facts.most?.id, facts.mostCount]).toEqual([2, 3, 1, 2]);
    expect([facts.farthest?.a, facts.farthest?.b].sort()).toEqual(["Champagne", "Pauillac"]);
  });

  it("copes with an empty cellar", () => {
    expect(insights({ ...cellar, bottles: [] })).toMatchObject({ all: 0, most: null, bestYear: null, average: null });
  });
});

describe("the town of the estate", () => {
  const near = { at: [48.2, 7.36] as [number, number], country: "france" as const, area: "alsace" };
  const far = { at: [48.86, 2.35] as [number, number], country: "france" as const, area: "champagne" };
  const wine = { appellation: "Alsace", name: "", region: "", country: "France" };

  it("places the wine better than its appellation, when it is in the same area", () => {
    expect(originOf({ ...wine, town_places: [far, near] })).toMatchObject({ area: "alsace", place: "Alsace", home: near.at });
    expect(originOf({ ...wine, town_places: [far] })!.home).toEqual(originOf(wine)!.at);
  });
  it("puts on the map a wine that only says France, unless several towns have that name", () => {
    const table = { ...wine, appellation: "Vin de France" };
    expect(originOf({ ...table, town_places: [near] })).toMatchObject({ area: "alsace", place: null, home: near.at });
    expect(originOf({ ...table, town_places: [near, far] })).toBeNull();
  });
});
