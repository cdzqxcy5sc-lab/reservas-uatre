// Service worker de Reservas UATRE: caché de la aplicación para uso sin conexión.
// Cambiar VERSION en cada publicación para forzar la actualización.
const VERSION = 'reservas-uatre-v1.1.8';
const RECURSOS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/estilos.css',
  './src/app.js',
  './src/almacenamiento.js',
  './src/core/categorias.js',
  './src/core/config.js',
  './src/core/fechas.js',
  './src/core/motor.js',
  './src/core/plantillas.js',
  './src/core/reconocimiento.js',
  './src/core/respaldo.js',
  './src/core/tarifas.js',
  './src/core/texto.js',
  './src/core/unicode.js',
  './src/core/validacion.js',
  './icons/logo-uatre.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(RECURSOS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.tipo === 'SKIP_WAITING') self.skipWaiting();
});

// Solo se atienden pedidos del propio sitio. La app no hace pedidos a terceros.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const enCache = await cache.match(req, { ignoreSearch: true });
    if (enCache) return enCache;
    try {
      const resp = await fetch(req);
      if (resp.ok && resp.type === 'basic') cache.put(req, resp.clone());
      return resp;
    } catch {
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }
  })());
});
