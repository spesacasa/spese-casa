const PREFISSO = 'spese-casa-';
const CACHE = PREFISSO + 'v4.1.0'; // cambiare a ogni rilascio
const BASE = ['./', 'index.html', 'style.css', 'app.js', 'manifest.json'];
const ICONE = ['icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(BASE.map(u => new Request(u, { cache: 'reload' })));
    // Un'icona mancante non deve bloccare l'installazione
    await Promise.allSettled(ICONE.map(u => cache.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // Solo le cache di questa app: su github.io l'origine è condivisa tra progetti
    const chiavi = await caches.keys();
    await Promise.all(chiavi.filter(k => k.startsWith(PREFISSO) && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Rete prima, cache se offline. Script Google e accesso non passano mai da qui.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) e.waitUntil(cache.put(req, res.clone()));
      return res;
    } catch {
      const salvata = await cache.match(req, { ignoreSearch: true });
      if (salvata) return salvata;
      if (req.mode === 'navigate') return cache.match('index.html');
      return new Response('Offline', { status: 503 });
    }
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(finestre => {
    const aperta = finestre.find(f => f.url.startsWith(self.registration.scope));
    return aperta ? aperta.focus() : self.clients.openWindow('./');
  }));
});
