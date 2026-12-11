// Fa funzionare l'app anche senza rete. Cambia VERSION a ogni rilascio.
// Le cache hanno tutte il prefisso "vehicle-": sullo stesso dominio c'è anche il Rig Book, le sue non si toccano.
const VERSION = "vehicle-shell-v13";
const LIB = "vehicle-lib-v1";
const SHELL = ["./", "index.html", "app.js", "scan.js", "docs.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
const NET_TIMEOUT = 3500; // con rete lenta si usa la copia salvata

self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"}))))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => (x.startsWith("vehicle-") || x.startsWith("scadenze-")) && x !== VERSION && x !== LIB).map(x => caches.delete(x))))
  .then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const req = e.request;
  if(req.method !== "GET") return;
  // lettori di PDF e foto (versioni fisse): si scaricano una volta e restano
  if(/^https:\/\/cdn\.jsdelivr\.net\/npm\/(pdfjs-dist|tesseract|@tesseract)/.test(req.url)){
    e.respondWith(caches.open(LIB).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if(res.ok){ const copy = res.clone(); e.waitUntil(c.put(req, copy)); }
      return res;
    }))));
    return;
  }
  const url = new URL(req.url);
  if(url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  const key = req.mode === "navigate" ? "./" : req;
  // prima la rete (così arriva subito la versione nuova); se è lenta o assente, la copia salvata
  const net = fetch(req, {cache: "no-cache"}).then(res => {
    if(res.ok && res.type === "basic"){ const copy = res.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(key, copy))); }
    return res;
  });
  const saved = () => caches.open(VERSION).then(c => c.match(key, {ignoreSearch: true}));
  e.respondWith(new Promise(resolve => {
    let done = false;
    const finish = r => { if(!done && r){ done = true; resolve(r); } };
    const t = setTimeout(() => saved().then(finish), NET_TIMEOUT);
    net.then(r => { clearTimeout(t); finish(r); })
       .catch(() => { clearTimeout(t); saved().then(r => r ? finish(r) : finish(Response.error())); });
  }));
});
