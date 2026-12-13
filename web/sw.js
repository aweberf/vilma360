// Service worker: funciona sem internet (casca do app) e recebe notificações.
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js', './config.js');
firebase.initializeApp(self.VILMA360_CONFIG.firebase);
firebase.messaging(); // mensagens com "notification" são exibidas automaticamente

const CACHE = 'v360-v1';
const SHELL = ['./', './index.html', './platform.js', './config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Firebase e CDNs seguem direto
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then((ws) => { for (const w of ws) { w.navigate('./#painel'); return w.focus(); } return clients.openWindow('./#painel'); }));
});
