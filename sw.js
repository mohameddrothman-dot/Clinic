/* =========================================================
   sw.js — بيخلّي التطبيق يشتغل بدون إنترنت
   مهم: كل ما تعدّل أي ملف، كبّر رقم VERSION (v1 → v2 ...)
   ========================================================= */
const VERSION = 'v19';
const CACHE = 'clinics-' + VERSION;
const FILES = [
  './', './index.html', './manifest.json',
  './styles.css', './config.js', './db.js', './crypto.js', './sync.js', './app.js', './heic2any.js',
  './cairo-arabic.woff2', './cairo-latin.woff2',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('clinics-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (new URL(e.request.url).pathname.endsWith('/sw.js')) return;   // دايماً من الشبكة: لفحص إجبار التحديث
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit ||
      fetch(e.request).catch(() => e.request.mode === 'navigate' ? caches.match('./index.html') : undefined))
  );
});
















