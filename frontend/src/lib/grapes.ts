/** One name for each grape, however the label or the AI spelled it. */
import { plain } from "./origin";

const SAME: Record<string, string> = {
  "shiraz": "Syrah", "sauvignon": "Sauvignon Blanc", "meunier": "Pinot Meunier", "grenache noir": "Grenache",
  "garnacha": "Grenache", "cot": "Malbec", "auxerrois cot": "Malbec", "rolle": "Vermentino", "vermentinu": "Vermentino",
  "muscat blanc": "Muscat", "muscat blanc a petits grains": "Muscat", "muscat a petits grains": "Muscat",
  "melon de bourgogne": "Melon de Bourgogne", "ploussard": "Poulsard", "tokay pinot gris": "Pinot Gris", "pinot grigio": "Pinot Gris",
};

const title = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

export const grapeName = (grape: string) => SAME[plain(grape)] ?? title(grape.trim().replace(/-/g, " "));

export const grapesOf = (wine: { grapes: string[] }) => [...new Set(wine.grapes.map(grapeName))];
