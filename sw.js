/* =========================================================
   PUB GOLF — Minimaler Network-First Service Worker (PWA)
   Ermöglicht den Android-Install-Prompt ohne Firebase oder
   config.js zu cachen.
========================================================= */
const CACHE_NAME = "pub-golf-shell-v20261231o";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Niemals externe APIs (Firebase, OSM-Tiles, CDN) oder config.js cachen
  if (url.origin !== self.location.origin) return;
  if (url.pathname.toLowerCase().endsWith("/config.js") || url.pathname.toLowerCase() === "/config.js") return;

  const isNavigate = req.mode === "navigate";
  const hasSensitiveQuery = url.searchParams.has("token") || url.searchParams.has("player");
  const scopeBase = self.registration?.scope || self.location.href;
  const cacheKey = isNavigate ? new Request(new URL("./index.html", scopeBase)) : req;

  event.respondWith(
    (isNavigate ? fetch(req.url, { cache: "no-cache", redirect: "follow" }) : fetch(req))
      .then((res) => {
        if (res && res.ok && res.type === "basic" && !hasSensitiveQuery) {
          const clone = res.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone)).catch(() => {}));
        }
        return res;
      })
      .catch(async () => {
        const cached = (await caches.match(cacheKey)) || (isNavigate ? await caches.match(new URL("./", scopeBase)) : null);
        return cached || new Response("Offline – Pub Golf benötigt eine Verbindung.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      })
  );
});
