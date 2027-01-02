/** Changes made without a signal. They live in the phone's own database, and survive closing the app. */
import { type Change, localReading, type Waiting } from "./changes";

const STORE = "changes";
let waiting: Waiting[] = [];
/** Accepted by the server, but not yet in the cellar it last gave us. */
let sent: Waiting[] = [];
/** First what is shown on top of the cellar, then what is still to send. */
type Listener = (shown: Waiting[], waiting: Waiting[]) => void;
let listener: Listener = () => undefined;
const pictures = new Map<string, string>();

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let opening: Promise<IDBDatabase> | null = null;
function database() {
  opening ??= (() => {
    const request = indexedDB.open("cellarlens", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "n" });
    return done(request);
  })();
  // A failure now must not be remembered for ever.
  opening.catch(() => (opening = null));
  return opening;
}

/** Resolves once the phone has really written it down. */
async function write(action: (store: IDBObjectStore) => void) {
  const transaction = (await database()).transaction(STORE, "readwrite");
  const end = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
  action(transaction.objectStore(STORE));
  await end;
}

function changed(next: Waiting[]) {
  waiting = next;
  listener([...sent, ...waiting], waiting);
}

function forget(gone: Waiting[]) {
  for (const { key } of gone) {
    const url = pictures.get(localReading(key));
    if (url) URL.revokeObjectURL(url);
    pictures.delete(localReading(key));
  }
}

/** Without a database nothing can wait, but the app still works online. */
const loaded: Promise<void> = (async () => {
  try {
    const kept = await done((await database()).transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Waiting[]>);
    changed([...kept, ...waiting]);
  } catch {
    // Private browsing.
  }
})();

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

export const outbox = {
  loaded,
  newKey,
  all: () => waiting,
  /** Those the server has not answered yet, oldest first. */
  todo: () => waiting.filter((w) => w.refused === undefined),
  listen: (next: Listener) => {
    listener = next;
    changed(waiting);
  },
  async add(change: Change, key: string, at: string, tried = false): Promise<Waiting> {
    await loaded;
    const entry = { n: Math.max(0, ...waiting.map((w) => w.n), lastNumber()) + 1, key, at, change, tried };
    await write((store) => store.add(entry));
    remember(entry.n);
    changed([...waiting, entry]);
    // Ask the phone not to throw this away when it runs short of space.
    void navigator.storage?.persist?.().catch(() => undefined);
    return entry;
  },
  async remove(n: number) {
    await write((store) => store.delete(n));
    forget(waiting.filter((w) => w.n === n));
    changed(waiting.filter((w) => w.n !== n));
  },
  /** Delivered: gone from the phone, but still shown until the server's cellar has it. */
  async sent(n: number) {
    await write((store) => store.delete(n));
    sent = [...sent, ...waiting.filter((w) => w.n === n)];
    changed(waiting.filter((w) => w.n !== n));
  },
  toSettle: () => sent,
  settle(done: Waiting[]) {
    if (!done.length) return;
    sent = sent.filter((w) => !done.includes(w));
    forget(done);
    changed(waiting);
  },
  async edit(n: number, more: Partial<Waiting>) {
    const entry = waiting.find((w) => w.n === n);
    if (!entry) return;
    const next = { ...entry, ...more };
    await write((store) => store.put(next));
    changed(waiting.map((w) => (w.n === n ? next : w)));
  },
  /** The photo of a label that is still only in this phone. */
  picture(readingId: string): string | null {
    const known = pictures.get(readingId);
    if (known) return known;
    const entry = [...sent, ...waiting].find((w) => localReading(w.key) === readingId);
    if (entry?.change.kind !== "reading") return null;
    const url = URL.createObjectURL(new Blob([entry.change.photos[0]], { type: "image/jpeg" }));
    pictures.set(readingId, url);
    return url;
  },
};

// Numbers are never used twice, or a new bottle could pass for an old one still on screen.
const LAST = "last-change";
function lastNumber() {
  try {
    return Number(localStorage.getItem(LAST)) || 0;
  } catch {
    return 0;
  }
}
function remember(n: number) {
  try {
    localStorage.setItem(LAST, String(n));
  } catch {
    // Only a comfort.
  }
}
