/* Keeps a full copy of the app for offline use. Everything is served from that copy, so all files
   always belong to the same version. A new version is fetched beside it and waits until the app
   has been closed, unless the person asks for it before switching the sound on.
   Run `node tests/stamp.js` after changing any file: it updates VERSION. */
const VERSION = '1.6.0+6fe470';
const FILES = [
  './', 'manifest.webmanifest', 'css/app.css',
  'fonts/familjen-grotesk.woff2',
  'js/main.js', 'js/audio.js', 'js/awake.js', 'js/box.js', 'js/chart.js', 'js/controls.js', 'js/database.js', 'js/files.js', 'js/harmony.js', 'js/jams.js', 'js/look.js', 'js/midi.js', 'js/names.js', 'js/patches.js', 'js/patterns.js',
  'js/cutting.js', 'js/samples.js', 'js/sampling.js', 'js/saving.js', 'js/side.js', 'js/scope.js', 'js/store.js', 'js/stress.js', 'js/stress-run.js', 'js/upgrade.js', 'js/waves.js',
  'js/ui/add.js', 'js/ui/cut-sheet.js', 'js/ui/chart-sheet.js', 'js/ui/designer.js', 'js/ui/dom.js', 'js/ui/effect-parts.js', 'js/ui/jam.js', 'js/ui/jams.js', 'js/ui/key.js', 'js/ui/keyboard.js', 'js/ui/knob.js', 'js/ui/lane.js', 'js/ui/lfo-sheet.js', 'js/ui/many.js', 'js/ui/midi-sheet.js', 'js/ui/mini.js', 'js/ui/mix.js', 'js/ui/own-effects.js', 'js/ui/pad-editor.js', 'js/ui/panel.js', 'js/ui/sampling-sheet.js', 'js/ui/side.js', 'js/ui/slider.js', 'js/ui/step-sheet.js', 'js/ui/strip.js', 'js/ui/surface.js', 'js/ui/track.js', 'js/ui/variations.js', 'js/ui/wave.js', 'js/ui/wave-art.js', 'js/ui/wave-picker.js',
  'audio/worklet.js', 'audio/arp.js', 'audio/engine.js', 'audio/follow.js', 'audio/lfo.js', 'audio/limiter.js', 'audio/listener.js', 'audio/midi-out.js', 'audio/own.js', 'audio/recorder.js', 'audio/sequencer.js', 'audio/side.js', 'audio/stress-rig.js', 'audio/waves.js',
  'audio/effects/bus.js', 'audio/effects/delay.js', 'audio/effects/drive.js', 'audio/effects/duck.js', 'audio/effects/chorus.js', 'audio/effects/filter.js', 'audio/effects/glitch.js', 'audio/effects/performance.js', 'audio/effects/reverb.js',
  'audio/instruments/drums.js', 'audio/instruments/drum-characters.js', 'audio/instruments/fold.js', 'audio/instruments/glod.js', 'audio/instruments/poly.js', 'audio/instruments/sampler.js', 'audio/instruments/veck.js',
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
