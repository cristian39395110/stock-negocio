// Permite abrir la aplicación sin internet (modo offline de ventas).
// Guarda solo la aplicación (HTML, JS, CSS); nunca las respuestas de /api.
const CACHE = 'forrajera-app-v1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/', '/index.html'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(claves => Promise.all(claves.filter(c => c !== CACHE).map(c => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Pantallas: primero la red (versión nueva); sin conexión, la última guardada.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => { const copia = res.clone(); caches.open(CACHE).then(c => c.put('/index.html', copia)); return res; })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Archivos de la app (llevan un hash en el nombre): de la copia local si existen.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(guardado => guardado || fetch(req).then(res => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
        return res;
      }))
    );
  }
});
