// Retired cache worker. Never cache authenticated API responses or client links.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil(caches.delete('app-cache-v1').then(() => self.registration.unregister()));
});
