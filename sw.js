/* Immer zuerst das Neueste aus dem Netz, ohne Internet die gespeicherte Fassung. */
const CACHE = 'stundenzettel', FILES = ["./", "app.css", "app.js", "backup.js", "icon-180.png", "icon-192.png", "icon-512.png", "lib/de-lizenz.txt", "lib/de.js", "lib/pdf-lib.min.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "lists.js", "manifest.webmanifest", "pdf.js", "spell.js", "store.js", "web.js"];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), old = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await cache.put(e.request, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.catch(() => old), new Promise(ok => setTimeout(ok, 4000, old))]);
  })());
});
