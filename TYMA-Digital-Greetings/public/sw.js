// Network-first service worker. Pages and scripts always come from the server when online,
// so a redeploy shows the new design at once. The cache is only a fallback when offline.
const CACHE = "tyma-shell-v5-2026-12-28";
const SHELL = ["/", "/index.html", "/admin.html", "/styles.css", "/card.js", "/common.js", "/app.js", "/admin.js", "/tyma-logo.jpg", "/manifest.webmanifest", "/fonts/fonts.css"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/") || url.origin !== location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then(cached => cached || caches.match("/index.html")))
  );
});
