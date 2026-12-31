/* =========================================================
   PUB GOLF — Minimaler Network-First Service Worker (PWA)
   Ermöglicht den Android-Install-Prompt ohne Firebase oder
   config.js zu cachen.
========================================================= */
const CACHE_NAME = "pub-golf-shell-v20261231h";

self.addEventListener("install", () => {
  self.skipWaiting();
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
  if (url.pathname.endsWith("/config.js") || url.pathname === "/config.js") return;

  const fetchReq = req.mode === "navigate" ? new Request(req, { cache: "no-cache" }) : req;
  event.respondWith(
    fetch(fetchReq)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
