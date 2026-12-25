/* Keeps a full copy of the app for offline use. Everything is served from that copy, so all files
   always belong to the same version. A new version is fetched beside it and waits until the app
   has been closed, unless the person asks for it before switching the sound on.
   Run `node tests/stamp.js` after changing any file: it updates VERSION. */
const VERSION = '0.1-94bdd0';
const FILES = [
  './', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/audio.js', 'js/scope.js', 'js/stress.js', 'js/stress-run.js',
  'audio/worklet.js', 'audio/engine.js', 'audio/limiter.js', 'audio/stress-rig.js', 'audio/instruments/glod.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];
const CACHE = `hard-${VERSION}`;

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(names => Promise.all(names.filter(n => n.startsWith('hard-') && n !== CACHE).map(n => caches.delete(n))))
));

self.addEventListener('message', e => {
  if (e.data === 'version') e.ports[0].postMessage(VERSION);
  if (e.data === 'take over') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request)));
});
