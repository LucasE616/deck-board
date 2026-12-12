// Service worker do Deck Board: guarda a interface no celular para o app abrir mesmo com o
// notebook desligado. Os comandos (/api/, /ws) sempre vão direto para o notebook.
const CACHE = 'deck-board-v5';
const SHELL = [
  '/',
  '/style.css',
  '/theme.js',
  '/app.js',
  '/touchpad.js',
  '/instalar.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/fonts/jetbrains-mono-latin.woff2',
  '/fonts/jetbrains-mono-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/health' || url.pathname === '/pair'
    || url.pathname.endsWith('.crt') || url.pathname === '/info.json') return;

  // Interface: rede primeiro (versão nova na hora). Se o notebook não responder em 1,5 s
  // (desligado ou longe), abre a cópia guardada e continua atualizando em segundo plano.
  const key = url.pathname;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key);
      const network = fetch(req).then((res) => {
        if (res.ok) cache.put(key, res.clone());
        return res;
      });
      if (!cached) return network;
      event.waitUntil(network.then(() => {}, () => {}));
      const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 1500));
      return Promise.race([network.catch(() => cached), timeout]);
    }),
  );
});
