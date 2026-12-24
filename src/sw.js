// Szablon service workera: vite.config.js wstawia listę plików wydania.
const CACHE = '__CACHE__';
const FILES = __FILES__;
// Serwer może dodać Vary: Origin, a skrypt i styl wysyłają Origin. Bez tego
// zapisane pliki nie pasowałyby do żądań i gra nie wstawałaby bez sieci.
const ANY = { ignoreVary: true };

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // Strona najpierw z sieci (nowe wydanie widać od razu), reszta ma hash w nazwie.
  event.respondWith(request.mode === 'navigate'
    ? fetch(request).catch(() => caches.match('/', ANY))
    : caches.match(request, ANY).then(cached => cached ?? fetch(request)));
});
