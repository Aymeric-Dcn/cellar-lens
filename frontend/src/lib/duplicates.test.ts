import { describe, expect, it } from "vitest";
import type { Wine } from "../types";
import { differences, lookAlikes, mayBeSame } from "./duplicates";

const wine = (producer: string, name: string, vintage: number | null = null, appellation = "") =>
  ({ id: 0, producer, name, vintage, appellation, colour: "red", not_same: [] as number[] }) as unknown as Wine;

describe("mayBeSame", () => {
  it.each([
    [wine("Briancourt", "Brut Rosé", null, "Champagne"), wine("Champagne Briancourt", "Champagne rosé")],
    [wine("Château Beychevelle", "Saint-Julien", 2004), wine("CHATEAU BEYCHEVELLE", "Grand Vin", 2004, "Saint-Julien")],
    [wine("Domaine Tempier", "Bandol", 2018), wine("Domaine Tempié", "Bandol", null)],
    [wine("", "Château Filhot", 2010, "Sauternes"), wine("Château Filhot", "Sauternes", 2010, "Sauternes")],
  ])("finds %#", (a, b) => {
    expect(mayBeSame(a, b)).toBe(true);
    expect(mayBeSame(b, a)).toBe(true);
  });

  it.each([
    [wine("Château d'Yquem", "Sauternes", 2015), wine("Château d'Yquem", "Sauternes", 2018)],
    [wine("Château Pavie", "Arômes de Pavie", 2017), wine("Château Pavie", "Saint-Émilion Grand Cru", 2017, "Saint-Émilion Grand Cru")],
    [wine("Château Margaux", "Margaux", 2004), wine("Château Boyd-Cantenac", "Margaux", 2004)],
    [wine("Guigal", "La Mouline", 2010, "Côte-Rôtie"), wine("Guigal", "La Landonne", 2010, "Côte-Rôtie")],
    [wine("", "Bandol", 2018), wine("", "Pauillac", 2018)],
  ])("leaves %# apart", (a, b) => expect(mayBeSame(a, b)).toBe(false));
});

it("does not ask again about wines told apart", () => {
  const [a, b] = [wine("Briancourt", "Rosé"), wine("Briancourt", "Brut")].map((w, i) => ({ ...w, id: i + 1 }));
  expect(lookAlikes([a, b])).toHaveLength(1);
  expect(lookAlikes([{ ...a, not_same: [2] }, b])).toEqual([]);
});

it("reports real differences only", () => {
  const ours = wine("Chateau Potensac", "Médoc", 2016);
  const read = { ...wine("Château Potensac", "MÉDOC", 2018), appellation: "" };
  expect(differences(ours, read)).toEqual(["vintage"]);
  expect(differences(ours, { ...ours, name: "Potensac" })).toEqual([]);
  expect(differences(ours, { ...ours, producer: "Château Latour" })).toEqual(["producer"]);
});
