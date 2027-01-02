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

import { type Change, localId, localReading, type Waiting } from "./lib/changes";
import { outbox } from "./lib/outbox";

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
/** These can wait in the phone instead, so there is no point in insisting. */
const CHANGE_MS = 12_000;
const CHANGE_PHOTO_MS = 45_000;

async function request(method: string, path: string, body?: unknown, once?: { key: string; patience: number }): Promise<Response> {
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal: AbortSignal.timeout(once?.patience ?? (method === "GET" ? READ_MS : WRITE_MS)),
      headers: { ...(body && !form ? { "Content-Type": "application/json" } : {}), ...(once ? { "X-Once": once.key } : {}) },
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

/** Whether the server answered last time. Starts hopeful. */
let reachable = true;
let heardAt = 0;
/** Ask a tiny question before sending something: on a weak signal, the answer comes fast or not at all. */
const PROBE_MS = 4_000;
const FRESH_MS = 5_000;
async function answers(): Promise<boolean> {
  if (!reachable || !navigator.onLine) return false;
  if (Date.now() - heardAt < FRESH_MS) return true;
  const response = await fetch("/api/session", { signal: AbortSignal.timeout(PROBE_MS) }).catch(() => null);
  reachable = response !== null && response.status < 500 && !response.headers.has("X-From-Cache");
  if (reachable) heardAt = Date.now();
  return reachable;
}

/** No answer at all, or one from a proxy standing in front of a server that sleeps. */
const unreachable = (e: unknown) => !(e instanceof ApiError) || [0, 502, 503, 504].includes(e.status);

function send({ key, at, change }: Pick<Waiting, "key" | "at" | "change">): Promise<Response> {
  const post = (path: string, body: unknown, patience = CHANGE_MS) => request("POST", path, body, { key, patience });
  switch (change.kind) {
    case "open": return post(`/bottles/${change.id}/open`, { rating: change.rating, tasting_note: change.note, keep: change.keep, at });
    case "restore": return post(`/bottles/${change.id}/restore`, undefined);
    case "move": return post(`/bottles/${change.id}/move`, { slot: change.slot });
    case "empty": return post("/bottles/empty", { bottle_ids: change.ids, empty: change.empty });
    case "delete": return request("DELETE", `/bottles/${change.id}`, undefined, { key, patience: CHANGE_MS });
    case "add": return post("/bottles", { wine_id: change.wine_id, slots: change.slots, unplaced: change.unplaced });
    case "shop": return request("PUT", `/wines/${change.id}/shopping`, { wanted: change.wanted }, { key, patience: CHANGE_MS });
    case "reading": {
      const form = new FormData();
      for (const photo of change.photos) form.append("files", new Blob([photo], { type: "image/jpeg" }), "label.jpg");
      form.append("slots", JSON.stringify(change.slots));
      form.append("unplaced", String(change.unplaced));
      return post("/readings", form, CHANGE_PHOTO_MS);
    }
  }
}

/** Make a change now, or keep it in the phone until the server can be reached. */
async function make(change: Change): Promise<Bottle[]> {
  await outbox.loaded;
  const ids = change.kind === "empty" ? change.ids : "id" in change ? [change.id] : [];
  if (ids.some((id) => id < 0)) throw new ApiError(0, "local");
  const entry = { key: outbox.newKey(), at: new Date().toISOString(), change };
  let tried = false;
  // What already waits goes first, or changes would be made in the wrong order.
  if (!outbox.todo().length && (await answers())) {
    try {
      tried = true;
      const response = await send(entry);
      const answer = response.status === 200 || response.status === 201 ? await response.json() : [];
      return Array.isArray(answer) ? answer : [answer];
    } catch (e) {
      // It may have arrived all the same. Its key keeps the server from making it twice.
      if (!unreachable(e)) throw e;
      reachable = false;
    }
  }
  if (change.kind === "restore") {
    // Opened by mistake a minute ago: it never has to leave the phone.
    const opening = outbox.todo().find((w) => w.change.kind === "open" && w.change.id === change.id);
    if (opening && !(await sentAlready(opening))) return [];
  }
  const { n } = await outbox.add(change, entry.key, entry.at, tried);
  return [{ id: localId(n) } as Bottle];
}

/** A change that was tried once may be known to the server, so it can only be undone by another one. */
async function sentAlready(entry: Waiting): Promise<boolean> {
  if (entry.tried) return true;
  await outbox.remove(entry.n);
  return false;
}

let sending: Promise<boolean> | null = null;

export const api = {
  reachable: () => reachable,
  /** Send what waited in the phone, in order. True when the cellar on the server has changed. */
  flush: () => {
    sending ??= (async () => {
      await outbox.loaded;
      let moved = false;
      for (const entry of outbox.todo()) {
        try {
          await outbox.edit(entry.n, { tried: true });
          await send(entry);
          await outbox.sent(entry.n);
          moved = true;
        } catch (e) {
          const { status } = e as ApiError;
          // Out of reach, signed out or in trouble: later. Anything else will not get better by itself.
          if (unreachable(e)) reachable = false;
          if (unreachable(e) || status === 401 || status >= 500) break;
          // Someone else already took it away.
          if (status === 404 && entry.change.kind === "delete") await outbox.remove(entry.n);
          else await outbox.edit(entry.n, { refused: status });
        }
      }
      return moved;
    })().finally(() => (sending = null));
    return sending;
  },

  session: () => call<Session>("GET", "/session"),
  signIn: (password: string) => call<void>("POST", "/session", { password }),
  /** Stale when the service worker answered in place of an unreachable server. */
  cellar: async () => {
    const sent = outbox.toSettle();
    try {
      const response = await request("GET", "/cellar");
      const cellar: Cellar = await response.json();
      const stale = response.headers.has("X-From-Cache");
      reachable = !stale;
      if (reachable) heardAt = Date.now();
      // What was sent before asking is now part of the answer.
      return { cellar, stale, settle: () => void (stale || outbox.settle(sent)) };
    } catch (e) {
      if (unreachable(e)) reachable = false;
      throw e;
    }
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
  setShopping: (id: number, wanted: boolean) => make({ kind: "shop", id, wanted }),
  tasting: (id: number, lang: string) => call<Tasting | null>("GET", `/wines/${id}/tasting?lang=${lang}`),
  writeTasting: (id: number, lang: string) => call<Tasting>("POST", `/wines/${id}/tasting?lang=${lang}`),
  discovery: (id: number) => call<Discovery | null>("GET", `/wines/${id}/discover`),
  discover: (id: number) => call<Discovery>("POST", `/wines/${id}/discover`),
  rereadWine: (id: number) => call<LabelDraft>("POST", `/wines/${id}/reread`),

  addBottles: (wine_id: number, slots: Slot[], unplaced: number) =>
    make({ kind: "add", wine_id, slots, unplaced }),
  moveBottle: (id: number, slot: Slot | null) =>
    make({ kind: "move", id, slot }),
  openBottle: (id: number, rating: number | null = null, tasting_note = "", keep = false) =>
    make({ kind: "open", id, rating, note: tasting_note, keep }),
  restoreBottle: (id: number) => make({ kind: "restore", id }),

  deleteBottle: (id: number) => make({ kind: "delete", id }),

  markEmpty: (bottle_ids: number[], empty: boolean) =>
    make({ kind: "empty", ids: bottle_ids, empty }),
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
  addReading: async (photos: Blob[], slots: Slot[], unplaced: number) =>
    make({ kind: "reading", slots, unplaced, photos: await Promise.all(photos.map((p) => p.arrayBuffer())) }),
  deleteReading: async (id: string) => {
    const local = outbox.all().find((w) => localReading(w.key) === id);
    if (local && (await sentAlready(local))) throw new ApiError(0, "local");
    if (!local) await call<void>("DELETE", `/readings/${id}`);
  },
  readingUrl: (id: string, photo = 0) => outbox.picture(id) ?? `/api/readings/${id}/${photo}`,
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
