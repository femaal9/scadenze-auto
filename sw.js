// Fa funzionare l'app anche senza rete. Cambia VERSION a ogni rilascio.
const VERSION = "vehicle-shell-v6";
const LIB = "vehicle-lib-v1";
const SHELL = ["./", "index.html", "scan.js", "docs.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"}))))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => (x.startsWith("vehicle-") || x.startsWith("scadenze-")) && x !== VERSION && x !== LIB).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// prima la rete (così arriva subito la versione nuova), poi la copia salvata
self.addEventListener("fetch", e => {
  const req = e.request;
  if(req.method !== "GET") return;
  if(/^https:\/\/cdn\.jsdelivr\.net\/npm\/(pdfjs-dist|tesseract)/.test(req.url)){
    e.respondWith(caches.open(LIB).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if(res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  if(new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req, {cache: "no-cache"}).then(res => {
    if(res.ok){ const copy = res.clone(); caches.open(VERSION).then(c => c.put(req.mode === "navigate" ? "./" : req, copy)); }
    return res;
  }).catch(() => caches.open(VERSION).then(c => c.match(req.mode === "navigate" ? "./" : req, {ignoreSearch: true}))));
});
