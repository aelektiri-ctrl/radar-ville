// Service worker : coquille hors ligne (stale-while-revalidate) + API GET en réseau d'abord avec repli sur cache.
const V = 'mr-v2';
const SHELL = ['/', '/index.html', '/styles.css', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png',
  '/js/app.js', '/js/core.js', '/js/catalog.js', '/js/score.js', '/js/scanner.js', '/js/finance.js', '/js/forecast.js', '/js/prospect.js', '/js/promote.js'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== V && k !== `${V}-api`) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/act/') || url.pathname === '/api/ai') return; // actions : jamais de cache
  if (url.pathname.startsWith('/api/data/')) {
    e.respondWith((async () => {
      const c = await caches.open(`${V}-api`);
      try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; } catch {
        return (await c.match(req)) || new Response(JSON.stringify({ ok: false, error: 'Hors ligne' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(V);
    const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('/index.html') : null);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('Hors ligne', { status: 503 });
  })());
});
