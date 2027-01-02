// Cellars have thick walls and no signal: keep the app, the last known
// inventory and its pictures in the phone. The page says what to keep.
const CACHE = "cellarlens-v1";
const PICTURES = /^\/api\/(photos|room|readings)\//;
const NOTES = /^\/api\/wines\/\d+\/(tasting|dishes|discover)$/;
const AT_ONCE = 4;

const open = () => caches.open(CACHE);
const assetsOf = (html) => [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])];
const pathOf = (request) => new URL(request.url).pathname;

/** The page is worth nothing without its scripts: keep it only once they are all here. */
async function keepPage(response) {
  const cache = await open();
  const old = await cache.match("/");
  const [next, before] = [await response.clone().text(), old ? await old.text() : ""];
  const wanted = assetsOf(next);
  const kept = (await cache.keys()).map(pathOf);
  const missing = wanted.filter((path) => !kept.includes(path));
  if (next === before && !missing.length) return;
  await cache.addAll(missing);
  await cache.put("/", response);
  // The version still on screen may need its own a little longer.
  const useful = new Set([...wanted, ...assetsOf(before)]);
  await Promise.all(kept.filter((p) => p.startsWith("/assets/") && !useful.has(p)).map((p) => cache.delete(p)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/", { cache: "no-store" }).then((page) => (page.ok ? keepPage(page) : Promise.reject(page.status))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// A phone that changes network, or a computer that fell asleep, leaves requests hanging.
const PATIENCE_MS = 6000;
// Opening the app asks three things in a row: wait for the first one only.
let silentAt = 0;

async function networkFirst(request, event) {
  const cache = await open();
  // Without a copy to show instead, waiting longer is the better choice.
  const known = await cache.match(request);
  const patience = Date.now() - silentAt < 20_000 ? 1500 : PATIENCE_MS;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), known ? patience : PATIENCE_MS * 4);
  try {
    const response = await fetch(request, { signal: stop.signal });
    // Something answers in place of the server, which is restarting.
    if ([502, 503, 504].includes(response.status) && known) throw new Error("away");
    silentAt = 0;
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil((pathOf(request) === "/" ? keepPage(copy) : cache.put(request, copy)).catch(() => undefined));
    }
    // Signed out: forget the private data too.
    if (response.status === 401) await caches.delete(CACHE);
    return response;
  } catch (error) {
    silentAt = Date.now();
    const cached = await cache.match(request);
    if (!cached) throw error;
    // Tell the app, so it can say that it is showing old data.
    const headers = new Headers(cached.headers);
    headers.set("X-From-Cache", "1");
    return new Response(cached.body, { status: cached.status, headers });
  } finally {
    clearTimeout(timer);
  }
}

async function cacheFirst(request) {
  const cache = await open();
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => undefined);
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (PICTURES.test(url.pathname) || url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(event.request));
  } else if (["/", "/api/cellar", "/api/session"].includes(url.pathname) || NOTES.test(url.pathname)) {
    event.respondWith(networkFirst(event.request, event));
  }
});

/** Fetch what the cellar needs before anyone goes down there, and forget what it no longer shows. */
async function prepare({ pictures, notes }, tell) {
  const cache = await open();
  const kept = new Set((await cache.keys()).map((r) => r.url));
  const full = (path) => new URL(path, location.origin).href;
  const wanted = new Set(pictures.map(full));
  const gone = [...kept].filter((url) => PICTURES.test(new URL(url).pathname) && !wanted.has(url));
  await Promise.all(gone.map((url) => cache.delete(url)));
  // Notes can be written again, so they are always asked for. Pictures never change.
  const todo = [...notes, ...pictures.filter((path) => !kept.has(full(path)))];
  let left = todo.length;
  let failed = 0;
  tell(left, failed);
  const next = async () => {
    for (let path = todo.shift(); path; path = todo.shift()) {
      try {
        const response = await fetch(path);
        // A picture that no longer exists will not come back.
        if (response.ok) await cache.put(path, response);
        else if (response.status !== 404) failed++;
      } catch {
        failed++;
      }
      tell(--left, failed);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
}

self.addEventListener("message", (event) => {
  if (event.data?.kind !== "prepare") return;
  const tell = (left, failed) => event.source?.postMessage({ kind: "prepared", left, failed });
  event.waitUntil(prepare(event.data, tell).catch(() => tell(0, 1)));
});
