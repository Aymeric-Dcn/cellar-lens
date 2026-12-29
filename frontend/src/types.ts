export const COLOURS = ["red", "white", "rose", "sparkling", "sweet", "fortified"] as const;
export type Colour = (typeof COLOURS)[number];
export type Status = "too_young" | "ready" | "peak" | "drink_soon" | "past";

export interface RackIn {
  name: string;
  rows: number;
  cols: number;
  staggered: boolean;
  slot_w_mm: number;
  slot_h_mm: number;
  marker_mm: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
}
export interface Rack extends RackIn {
  id: number;
}

export interface Years {
  drink_from: number;
  peak_from: number;
  peak_to: number;
  drink_to: number;
}

export interface WineIn {
  producer: string;
  name: string;
  appellation: string;
  region: string;
  country: string;
  vintage: number | null;
  colour: Colour;
  style?: string | null;
  window?: Years | null;
  grapes: string[];
  price: number | null;
  notes: string;
  ai_ageing?: [number, number] | null;
}
export interface Wine extends Omit<WineIn, "window" | "ai_ageing">, Years {
  id: number;
  style: string;
  window_source: "appellation" | "style" | "ai" | "manual";
  status: Status;
  photo_ids: number[];
}

export interface Slot {
  rack_id: number;
  row: number;
  col: number;
}
export interface Bottle {
  id: number;
  wine_id: number;
  rack_id: number | null;
  row: number | null;
  col: number | null;
  added_at: string;
  opened_at: string | null;
  rating: number | null;
  tasting_note: string;
  photo_ids: number[];
}

export interface Cellar {
  year: number;
  racks: Rack[];
  wines: Wine[];
  bottles: Bottle[];
}

export interface LabelDraft {
  wine: WineIn;
  window: Years;
  window_source: string;
  style: string;
  confidence: "low" | "medium" | "high";
}

export interface RecommendIn {
  dish: string;
  colours: Colour[];
  max_price: number | null;
  occasion: "everyday" | "special";
}
export interface Suggestion {
  wine_id: number;
  bottle_ids: number[];
  score: number;
  pairing: number | null;
  status: Status;
  reasons: string[];
}
export interface Recommendation {
  dish_understood: boolean | null;
  dish_labels_en: string[];
  dish_labels_fr: string[];
  dish_source: "rules" | "ai" | null;
  suggestions: Suggestion[];
  held_back: Suggestion[];
  over_budget: number;
  too_young: number;
}

export interface Session {
  signed_in: boolean;
  ai: boolean;
  keep_above: number;
}
