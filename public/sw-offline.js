/* The one page that works without a connection: /downloads, where recordings
   saved on this device are played. Loaded by sw.js.

   It keeps that page and the scripts and styles it names, and nothing else.
   /downloads is built ahead of time and is the same for everybody: it holds
   nothing about the person, whose saved recordings are in IndexedDB. Pages with
   anyone's data in them, and every API answer, still always come from the
   network. */
const OFFLINE_CACHE = 'portal-offline-v1';
const keptOffline = (url) =>
  url.origin === self.location.origin && (url.pathname === '/downloads' || url.pathname.startsWith('/_next/static/'));

self.addEventListener('message', (event) => {
  const urls = event.data && event.data.type === 'keep-offline' && Array.isArray(event.data.urls) ? event.data.urls : [];
  const wanted = urls.map((url) => new URL(url, self.location.origin)).filter(keptOffline);
  if (!wanted.length) return;
  event.waitUntil(
    (async () => {
      const fetched = await Promise.all(wanted.map(async (url) => [url.href, await fetch(url.href)]));
      /* All or nothing: half of a page is worse than last week's whole one. */
      if (fetched.some(([, res]) => !res.ok || res.redirected)) return;
      const cache = await caches.open(OFFLINE_CACHE);
      const keep = new Set(fetched.map(([href]) => href));
      await Promise.all(fetched.map(([href, res]) => cache.put(href, res)));
      for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request);
    })().catch(() => {})
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !keptOffline(new URL(event.request.url))) return;
  event.respondWith(
    fetch(event.request).catch(() =>
      caches
        .open(OFFLINE_CACHE)
        .then((cache) => cache.match(event.request, { ignoreSearch: true, ignoreVary: true }))
        .then((hit) => hit || Response.error())
    )
  );
});
