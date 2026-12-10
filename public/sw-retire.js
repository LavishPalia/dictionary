// Served as /sw.js on Panna's old addresses once the site has its own domain (src/lib/host-redirects.mjs). The worker
// installed there can't follow the redirect to the new domain (it would keep serving its cached pages), so this one
// replaces it on the next update check, removes itself and the caches, and reloads the open tabs: they then go to the
// network, which redirects them. Saved words and settings stay in that address's local storage; they can't move.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const name of await caches.keys()) if (name.startsWith('panna-')) await caches.delete(name);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      try { await client.navigate(client.url); } catch {}
    }
  })());
});
