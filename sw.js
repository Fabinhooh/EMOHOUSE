// EMOHOUSE hub — service worker (casca offline de todas as áreas).
// Navegações: network-first (online pega versão nova; offline cai no cache).
// Supabase NUNCA é cacheado. CDNs: cache-first com preenchimento em runtime.
const VERSION = '3.68';
const SHELL_CACHE = 'emohouse-hub-shell-' + VERSION;
const RUNTIME_CACHE = 'emohouse-hub-runtime-' + VERSION;
const SHELL_URLS = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.svg', './icon-512.svg', './icon-maskable.svg',
  './shared/hub.css?v=3.68', './shared/session-bridge.js', './shared/theme.js', './shared/guest-gate.js', './shared/permissions.js', './shared/document-links.js', './shared/list-links.js', './shared/search-collapse.js', './shared/settings-categories.js', './shared/vendor/zxing-browser.min.js',
  './financas/', './financas/index.html',
  './estoque/', './estoque/index.html',
  './automacoes/', './automacoes/index.html',
  './mais/', './mais/index.html',
  './cabelo/', './cabelo/index.html',
  './cronograma/', './cronograma/index.html',
  './saude-casa/', './saude-casa/index.html',
  './documentos/', './documentos/index.html',
  './prestadores/', './prestadores/index.html',
  './listas/', './listas/index.html',
  './casa/', './casa/index.html', './casa/casa-core.js',
  './vida/', './vida/index.html',
  './arquivos/', './arquivos/index.html',
  './playlist/', './playlist/index.html',
  './acervo/', './acervo/index.html',
  './saude/', './saude/index.html'
];
const CDN_HOSTS = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com', 'unpkg.com'];
// CDN essencial pré-cacheado na instalação (fase 6): sem isso, abrir o
// Estoque/Finanças pela primeira vez já offline vinha sem Tailwind/ícones.
const CDN_SHELL_URLS = [
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.allSettled(SHELL_URLS.map(u => shell.add(u)));
    const runtime = await caches.open(RUNTIME_CACHE);
    await Promise.allSettled(CDN_SHELL_URLS.map(u => runtime.add(u)));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== SHELL_CACHE && k !== RUNTIME_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.hostname.endsWith('.supabase.co')) return; // dados nunca em cache
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(event.request, { cache: 'no-cache' });
        const cache = await caches.open(SHELL_CACHE);
        cache.put(event.request, fresh.clone());
        return fresh;
      } catch (e) {
        return (await caches.match(event.request)) || (await caches.match('./index.html'));
      }
    })());
    return;
  }
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith((async () => {
      const hit = await caches.match(event.request);
      if (hit) return hit;
      const fresh = await fetch(event.request, { cache: 'no-cache' });
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(event.request, fresh.clone());
      return fresh;
    })());
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(event.request, { cache: 'no-cache' });
        const cache = await caches.open(SHELL_CACHE);
        cache.put(event.request, fresh.clone());
        return fresh;
      } catch (e) {
        return caches.match(event.request);
      }
    })());
  }
});
