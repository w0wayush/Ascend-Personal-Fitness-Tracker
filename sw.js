const CACHE = "__ASCEND_CACHE__",
  FILES = ["__ASCEND_ASSETS__"];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith("ascend-v2-") || k === "ascend-ai-v1") &&
                k !== CACHE,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/.netlify/")
  )
    return;
  if (event.request.mode === "navigate" || FILES.includes(url.pathname))
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) =>
          cache.match(
            event.request.mode === "navigate" ? "/index.html" : url.pathname,
          ),
        )
        .then((hit) => hit || fetch(event.request)),
    );
});
