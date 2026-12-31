// Vehicles ha cambiato indirizzo: si toglie il vecchio service worker con le SUE copie. Sullo stesso dominio c'è InPlace: le altre cache non si toccano
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^(?:vehicle|scadenze)-/.test(k)) await caches.delete(k)
  await self.registration.unregister()
})()))
