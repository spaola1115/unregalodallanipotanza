// Permette di riaprire la pagina dei giocatori anche senza segnale.
// I file del sito: prima la rete (cosi' gli aggiornamenti arrivano), poi la copia salvata.
// Librerie Firebase e caratteri: hanno indirizzi con la versione, quindi basta la copia salvata.
// I dati della caccia li tiene in memoria Firebase, non questo file.
'use strict';
const CACHE = 'caccia-v4';
const FILE = ['./', 'index.html', 'app.css', 'config.js', 'common.js', 'matcher.js', 'cruciverba.js', 'player.js',
  'db.js', 'firebase.js', 'locale.js', 'manifest.webmanifest', 'icone/icona-192.png'];
const ESTERNI = /^https:\/\/(www\.gstatic\.com\/firebasejs\/|fonts\.googleapis\.com\/|fonts\.gstatic\.com\/)/;
const ATTESA = 8000;
const base = new URL('./', self.location).pathname;

self.addEventListener('install', ev => {
  ev.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(FILE.map(f => c.add(new Request(f, { cache: 'no-store' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', ev => ev.waitUntil(
  caches.keys()
    .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim())
));

async function primaLaRete(req, chiave) {
  const cache = await caches.open(CACHE);
  const salvata = await cache.match(chiave);
  const ctl = new AbortController();
  const timer = salvata ? setTimeout(() => ctl.abort(), ATTESA) : 0;
  try {
    const r = await fetch(req.url, { signal: ctl.signal, cache: 'no-store' });
    if (r.ok) await cache.put(chiave, r.clone());
    else if (salvata) return salvata;
    return r;
  } catch (e) {
    if (salvata) return salvata;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function primaLaCopia(req) {
  const cache = await caches.open(CACHE);
  const salvata = await cache.match(req.url);
  if (salvata) return salvata;
  const r = await fetch(req);
  if (r.ok) await cache.put(req.url, r.clone());
  return r;
}

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin && u.pathname.startsWith(base)) {
    const nome = u.pathname.slice(base.length) || './';
    if (FILE.includes(nome)) ev.respondWith(primaLaRete(req, new URL(nome, self.location).href));
    return;
  }
  if (ESTERNI.test(req.url)) ev.respondWith(primaLaCopia(req));
});
