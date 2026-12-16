const CACHE_NAME = 'jedn-shell-v11';
const APP_SHELL = ['./', './index.html', './styles.css', './app.js', './supabase-config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('jedn-shell-') && key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  const shellUrl = new URL(self.registration.scope);
  const isShellAsset = APP_SHELL.some(path => new URL(path, shellUrl).href === requestUrl.href);
  if (!isShellAsset && event.request.mode !== 'navigate') return;

  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (isShellAsset && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const shell = await caches.match(new URL('./index.html', shellUrl).href);
        if (shell) return shell;
      }
      throw error;
    }
  })());
});
