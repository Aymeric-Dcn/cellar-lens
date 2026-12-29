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

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    // Signed out: forget the private data too.
    if (response.status === 401) await caches.delete(CACHE);
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (!cached) throw error;
    // Tell the app, so it can say that it is showing old data.
    const headers = new Headers(cached.headers);
    headers.set("X-From-Cache", "1");
    return new Response(cached.body, { status: cached.status, headers });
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
