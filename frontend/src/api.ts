import type {
  Bottle,
  Cellar,
  Completion,
  Discovery,
  Tasting,
  LabelDraft,
  Quad,
  Rack,
  RackIn,
  Recommendation,
  Reply,
  RecommendIn,
  Session,
  Slot,
  Wine,
  WineIn,
  Dish,
} from "./types";

export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached at all. */
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Reading must be quick. Photos on a weak signal, and the AI, need much longer. */
const READ_MS = 30_000;
const WRITE_MS = 180_000;

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal: AbortSignal.timeout(method === "GET" ? READ_MS : WRITE_MS),
      headers: body && !form ? { "Content-Type": "application/json" } : undefined,
      body: form ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline");
  }
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    const detail = answer?.detail;
    throw new ApiError(response.status, typeof detail === "string" ? detail : "");
  }
  return response;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body);
  return response.status === 204 ? (undefined as T) : response.json();
}

export const api = {
  session: () => call<Session>("GET", "/session"),
  signIn: (password: string) => call<void>("POST", "/session", { password }),
  /** Stale when the service worker answered in place of an unreachable server. */
  cellar: async () => {
    const response = await request("GET", "/cellar");
    const cellar: Cellar = await response.json();
    return { cellar, stale: response.headers.has("X-From-Cache") };
  },

  createRack: (rack: RackIn) => call<Rack>("POST", "/racks", rack),
  updateRack: (id: number, rack: RackIn) => call<Rack>("PUT", `/racks/${id}`, rack),
  deleteRack: (id: number) => call<void>("DELETE", `/racks/${id}`),

  createWine: (wine: WineIn) => call<Wine>("POST", "/wines", wine),
  updateWine: (id: number, wine: WineIn) => call<Wine>("PUT", `/wines/${id}`, wine),
  deleteWine: (id: number) => call<void>("DELETE", `/wines/${id}`),

  mergeWines: (id: number, other_id: number) => call<Wine>("POST", `/wines/${id}/merge`, { other_id }),
  tellApart: (id: number, other_id: number) => call<Wine>("POST", `/wines/${id}/different`, { other_id }),
  compareWines: (id: number, other_id: number) =>
    call<{ same: boolean; reason: string }>("POST", `/wines/${id}/compare`, { other_id }),
  dishesFor: (id: number) => call<Dish[]>("GET", `/wines/${id}/dishes`),
  setShopping: (id: number, wanted: boolean) => call<Wine>("PUT", `/wines/${id}/shopping`, { wanted }),
  tasting: (id: number, lang: string) => call<Tasting | null>("GET", `/wines/${id}/tasting?lang=${lang}`),
  writeTasting: (id: number, lang: string) => call<Tasting>("POST", `/wines/${id}/tasting?lang=${lang}`),
  discovery: (id: number) => call<Discovery | null>("GET", `/wines/${id}/discover`),
  discover: (id: number) => call<Discovery>("POST", `/wines/${id}/discover`),
  rereadWine: (id: number) => call<LabelDraft>("POST", `/wines/${id}/reread`),

  addBottles: (wine_id: number, slots: Slot[], unplaced: number) =>
    call<Bottle[]>("POST", "/bottles", { wine_id, slots, unplaced }),
  moveBottle: (id: number, slot: Slot | null) =>
    call<Bottle[]>("POST", `/bottles/${id}/move`, { slot }),
  openBottle: (id: number, rating: number | null = null, tasting_note = "", keep = false) =>
    call<Bottle>("POST", `/bottles/${id}/open`, { rating, tasting_note, keep }),
  restoreBottle: (id: number) => call<Bottle>("POST", `/bottles/${id}/restore`),

  deleteBottle: (id: number) => call<void>("DELETE", `/bottles/${id}`),

  markEmpty: (bottle_ids: number[], empty: boolean) =>
    call<Bottle[]>("POST", "/bottles/empty", { bottle_ids, empty }),
  valueWine: (id: number) => call<Wine>("POST", `/wines/${id}/value`),

  completion: () => call<Completion>("GET", "/completion"),
  startCompletion: () => call<Completion>("POST", "/completion"),
  stopCompletion: () => call<Completion>("DELETE", "/completion"),

  readLabel: (photos: Blob[]) => {
    const form = new FormData();
    for (const photo of photos) form.append("files", photo, "label.jpg");
    return call<LabelDraft>("POST", "/labels/read", form);
  },
  addPhoto: (owner: { wine_id: number } | { bottle_id: number }, photo: Blob, quad?: Quad | null) => {
    const form = new FormData();
    form.append("file", photo, "photo.jpg");
    for (const [key, value] of Object.entries(owner)) form.append(key, String(value));
    if (quad) form.append("quad", JSON.stringify(quad));
    return call<{ id: number }>("POST", "/photos", form);
  },
  /** Photos of a label to read later, and the bottles that carry it. */
  addReading: (photos: Blob[], slots: Slot[], unplaced: number) => {
    const form = new FormData();
    for (const photo of photos) form.append("files", photo, "label.jpg");
    form.append("slots", JSON.stringify(slots));
    form.append("unplaced", String(unplaced));
    return call<Bottle[]>("POST", "/readings", form);
  },
  deleteReading: (id: string) => call<void>("DELETE", `/readings/${id}`),
  readingUrl: (id: string, photo = 0) => `/api/readings/${id}/${photo}`,
  exportReadings: async (lang: string) => {
    const response = await request("GET", `/readings/export?lang=${lang}`);
    const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "cellarlens.zip";
    return new File([await response.blob()], name, { type: "application/zip" });
  },
  importReply: (reply: unknown) => call<Reply>("POST", "/readings/import", reply),
  /** Without corners, the AI looks for the label. */
  cutLabel: (id: number, quad: Quad | null) => call<Wine>("PUT", `/photos/${id}/label`, { quad }),
  labelUrl: ({ photo_id, version }: NonNullable<Wine["label"]>) => `/api/photos/${photo_id}/label?v=${version}`,
  deletePhoto: (id: number) => call<void>("DELETE", `/photos/${id}`),
  surfaceUrl: (name: string, version: string) => `/api/room/${name}?v=${version}`,
  scanUrl: (version: string) => `/api/room/scan?v=${version}`,
  photoUrl: (id: number) => `/api/photos/${id}`,

  recommend: (query: RecommendIn) => call<Recommendation>("POST", "/recommend", query),
};

/** Shrink on the phone: cellar connections are slow, and iPhone HEIC becomes JPEG. */
export async function shrinkPhoto(file: Blob, maxSide = 1600): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("photo"))), "image/jpeg", 0.85),
  );
}
