const CACHE = "devia-mobile-v5";
const APP_FILES = [
  "./",
  "./index.html",
  "./app.css?v=android-apk-4",
  "./app.js?v=android-apk-4",
  "./android-project.js",
  "./zip.js",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((name) => name.startsWith("devia-mobile-") && name !== CACHE).map((name) => caches.delete(name))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const runtimeCdn = ["esm.run", "esm.sh", "cdn.jsdelivr.net", "ga.jspm.io", "unpkg.com"].includes(url.hostname);
  if (!sameOrigin && !runtimeCdn) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
    }
    return response;
  })().catch(async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response("No hay conexión. Abre DevIA una vez conectado a Internet.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }));
});
