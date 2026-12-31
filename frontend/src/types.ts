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
  material: "wood" | "terracotta" | "shelf" | "pile" | "cabinet";
  /** Which cellar it belongs to. Empty for the main one. */
  place: string;
  /** [row, col] places without a slot, such as niches. */
  missing: [number, number][];
  /** Empty slots covered by the camera markers, clockwise from the top left. */
  marker_slots: [number, number][] | null;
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
  /** Where the estate is. */
  town?: string | null;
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
  /** What one bottle sells for today, once looked up. */
  value_low: number | null;
  value_high: number | null;
  value_at: string | null;
  value_sources: { url: string; title: string }[];
  /** Today's value if known, else the price paid. */
  worth: number | null;
  /** On the shopping list. */
  to_buy?: boolean;
  photo_ids: number[];
  /** The label cut out of its photo. */
  /** Every town of that name. */
  town_places?: { at: [number, number]; country: "france" | "italy"; area: string }[];
  /** Look-alikes already told apart. */
  not_same: number[];
  label: { photo_id: number; version: string; quad: Quad } | null;
}
/** Corners of a label in its photo, from 0 to 1, clockwise from its top left. */
export type Quad = [number, number][];

export interface Slot {
  rack_id: number;
  row: number;
  col: number;
}
export interface Bottle {
  id: number;
  /** Null until someone reads the label. */
  wine_id: number | null;
  rack_id: number | null;
  row: number | null;
  col: number | null;
  added_at: string;
  opened_at: string | null;
  rating: number | null;
  tasting_note: string;
  look: { capsule?: string | null; glass?: string | null };
  flipped: boolean;
  /** Kept as a souvenir: shown, never counted. */
  empty: boolean;
  /** Its label is photographed, and waits for someone to read it. */
  reading_id?: string | null;
  photo_ids: number[];
}

export interface Room {
  width: number;
  depth: number;
  height: number;
  /** Version of the picture on each surface that has one. */
  surfaces: Partial<Record<"floor" | "ceiling" | "terracotta", string>>;
  decor: { kind: "demijohn" | "wicker"; x: number; z: number; height: number }[];
  scan: string | null;
  scanned_at: string | null;
}

export interface Cellar {
  year: number;
  racks: Rack[];
  wines: Wine[];
  bottles: Bottle[];
  room: Room | null;
}

export interface LabelDraft {
  wine: WineIn;
  window: Years;
  window_source: string;
  style: string;
  confidence: "low" | "medium" | "high";
  quad: Quad | null;
}

export interface RecommendIn {
  dish: string;
  colours: Colour[];
  max_price: number | null;
  occasion: "everyday" | "special";
}
/** Something to cook for a wine. */
export interface Dish {
  en: string;
  fr: string;
  classic: boolean;
}
export type Age = "young" | "mature" | "old";
/** The sommelier's word, for such a wine rather than for this very bottle. */
export interface Tasting extends Record<Age, { look: string; nose: string; palate: string }> {
  summary: string;
  ageing: string;
  serve_low: number;
  serve_high: number;
  service: string;
}
/** A wine that is not in the cellar, found on the web. */
export interface Find {
  kind: "close" | "cheaper" | "finer" | "surprise";
  producer: string;
  name: string;
  appellation: string;
  region: string;
  country: string;
  colour: Colour;
  low: number | null;
  high: number | null;
  why_fr: string;
  why_en: string;
  source: { url: string; title: string };
}
export interface Discovery {
  found_at: string;
  finds: Find[];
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

/** What the file that came back changed. */
export interface Reply {
  bottles: number;
  added: number;
  completed: number;
  skipped: number;
}

export interface Completion {
  running: boolean;
  done: number;
  total: number;
  not_found: number[];
  failed: boolean;
}

export interface Session {
  signed_in: boolean;
  ai: boolean;
  can_value: boolean;
  keep_above: number;
}
