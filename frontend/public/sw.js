// Cellars have thick walls and no signal: keep the app, the last known
// inventory and the photos already seen available offline.
const CACHE = "cellarlens-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add("/")));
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

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  // Without a copy to show instead, waiting longer is the better choice.
  const known = await cache.match(request);
  const patience = Date.now() - silentAt < 20_000 ? 1500 : PATIENCE_MS;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), known ? patience : PATIENCE_MS * 4);
  try {
    const response = await fetch(request, { signal: stop.signal });
    silentAt = 0;
    if (response.ok) cache.put(request, response.clone());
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
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (["/api/photos/", "/api/room/"].some((p) => url.pathname.startsWith(p)) || url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(event.request));
  } else if (["/", "/api/cellar", "/api/session"].includes(url.pathname)) {
    event.respondWith(networkFirst(event.request));
  }
});
