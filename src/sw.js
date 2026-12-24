// Szablon service workera: vite.config.mjs wstawia listę plików wydania.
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

/** Zapisana strona także wtedy, gdy serwer odpowiada błędem, np. w trakcie wydania. */
async function page(request) {
  const response = await fetch(request).catch(() => null);
  if (response && response.status < 500) return response;
  return (await caches.match('/', ANY)) ?? response ?? Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // Strona najpierw z sieci (nowe wydanie widać od razu), reszta ma hash w nazwie.
  event.respondWith(request.mode === 'navigate'
    ? page(request)
    : caches.match(request, ANY).then(cached => cached ?? fetch(request)));
});
