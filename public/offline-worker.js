const CACHE = 'invozio-shell-v1';
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/', '/manifest.webmanifest', '/app-icon.svg', '/favicon.svg']))); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('invozio-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.searchParams.has('portal') || url.searchParams.has('reset') || url.pathname.startsWith('/shop/')) return;
  if (request.mode === 'navigate') { event.respondWith(fetch(request).then(response => { if (response.ok && url.pathname === '/' && !url.search) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put('/', copy))); } return response; }).catch(() => caches.match('/').then(cached => cached || new Response('Connect once to prepare the application shell.', { status: 503, headers: { 'Content-Type': 'text/plain' } })))); return; }
  // Production assets use hashed names. Dev source modules are deliberately not cached.
  if (url.pathname.startsWith('/assets/') || ['/app-icon.svg','/favicon.svg','/manifest.webmanifest'].includes(url.pathname)) event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => { if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy))); } return response; })));
});
