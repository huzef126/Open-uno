/* Card Clash service worker.
 *
 * - Precaches the app shell (offline-capable routes), hashed Next.js static assets, sounds and icons,
 *   using precache-manifest.json generated after `next build`.
 * - Navigations: network first, falling back to the cached page, then to /offline.
 *   Any /play/offline/<id> page is served from the cached offline-game shell (the page reads its id from the URL).
 * - Never caches the game server, /api routes, Socket.IO traffic or any cross-origin request.
 * - Updates wait until the page asks (SKIP_WAITING) so a running match is never interrupted.
 */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `card-clash-${VERSION}`;
const RUNTIME = `card-clash-runtime-${VERSION}`;
const SHELL = ['/', '/onboarding', '/play/offline', '/play/offline/_', '/rules', '/settings', '/stats', '/offline', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      let assets = [];
      try {
        const res = await fetch('/precache-manifest.json', { cache: 'no-store' });
        if (res.ok) assets = (await res.json()).assets || [];
      } catch {
        /* manifest missing in development */
      }
      // Pages first (must succeed), then assets best-effort in small batches.
      await cache.addAll(SHELL);
      for (let i = 0; i < assets.length; i += 20) {
        await Promise.allSettled(assets.slice(i, i + 20).map((url) => cache.add(url)));
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('card-clash-') && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isPrivate(url) {
  return url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // game server, fonts, anything external: straight to network
  if (isPrivate(url)) return;

  // React Server Component payloads for client navigations: network only (Next falls back to a full page load).
  if (req.headers.get('RSC') === '1' || url.searchParams.has('_rsc')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok && SHELL.includes(url.pathname)) {
            const cache = await caches.open(CACHE);
            await cache.put(url.pathname, fresh.clone());
          }
          return fresh;
        } catch {
          const cache = await caches.open(CACHE);
          if (url.pathname.startsWith('/play/offline/')) {
            const shell = await cache.match('/play/offline/_');
            if (shell) return shell;
          }
          return (await cache.match(url.pathname)) || (await cache.match('/offline')) || Response.error();
        }
      })(),
    );
    return;
  }

  // Hashed build assets never change: cache first.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/cards/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) (await caches.open(RUNTIME)).put(req, res.clone());
        return res;
      })(),
    );
  }
});
