// PyWidget service worker:
//  1) relays typed input() answers to the Python worker (which waits with a synchronous request)
//  2) caches Python files so the widget starts fast after the first time
const CACHE = "pywidget-v11";
const waiting = new Map();   // input id -> function that answers the waiting request
const early = new Map();     // answers that arrived before the request did

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("message", (e) => {
  const { id, text } = e.data || {};
  if (!id) return;
  const answer = waiting.get(id);
  if (answer) { waiting.delete(id); answer(text); }
  else early.set(id, text);
});

function textResponse(t) {
  return new Response(t, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  // input relay
  if (url.pathname.endsWith("/__pw_input__")) {
    const id = url.searchParams.get("id");
    if (early.has(id)) { const t = early.get(id); early.delete(id); e.respondWith(textResponse(t)); return; }
    e.respondWith(new Promise((resolve) => waiting.set(id, (t) => resolve(textResponse(t)))));
    return;
  }

  // cache-first for the big Python files (bundled core + CDN packages); they never change per version
  const isPyFile = url.pathname.includes("/vendor/pyodide/") ||
                   (url.hostname === "cdn.jsdelivr.net" && url.pathname.startsWith("/pyodide/"));
  if (e.request.method === "GET" && isPyFile) {
    e.respondWith((async () => {
      try {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) cache.put(e.request, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        return fetch(e.request);          // cache unavailable (e.g. embedded frame): go to the network
      }
    })());
  }
});
