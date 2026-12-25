/* Start-up: switch-on, keys, offline copy, install. */
import { audio } from './audio.js';
import { drawScope } from './scope.js';
import { initStress, openStress } from './stress.js';

const $ = id => document.getElementById(id);
const NOTES = [['C', 48], ['E♭', 51], ['F', 53], ['G', 55], ['B♭', 58], ['C', 60], ['E♭', 63], ['F', 65]];
let version = 'online';

// Switch-on
function showState() {
  document.body.classList.toggle('live', audio.running);
  $('power').hidden = audio.running;
  $('power').textContent = audio.started ? 'Tap to bring the sound back' : 'Switch on';
  $('update').hidden = !waiting || audio.started;
  if (waiting) $('offline').textContent = audio.started ? 'A new version is ready for next time' : 'A new version is ready';
}
$('power').onclick = async () => {
  try { await audio.start(); $('problem').hidden = true; } catch { $('problem').hidden = false; }
  showState();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.wake(); });

// Keys: each finger is followed on its own, and can slide from key to key
const fingers = new Map(), keys = $('keys');
const lit = () => { const on = new Set([...fingers.values()].map(k => k?.dataset.note)); for (const k of keys.children) k.classList.toggle('down', on.has(k.dataset.note)); };
function moveFinger(id, key) {
  const before = fingers.get(id);
  if (before === key) return;
  fingers.set(id, key);
  const others = [...fingers].filter(([k]) => k !== id).map(([, k]) => k);
  if (key && !others.includes(key)) audio.noteOn(+key.dataset.note);
  if (before && !others.includes(before)) audio.noteOff(+before.dataset.note);
  lit();
}
const liftFinger = id => { if (fingers.has(id)) { moveFinger(id, null); fingers.delete(id); } };
keys.append(...NOTES.map(([name, note]) => { const b = document.createElement('button'); b.textContent = name; b.dataset.note = note; b.setAttribute('aria-label', `Play ${name}${note < 60 ? ', low' : ', high'}`); return b; }));
keys.onpointerdown = e => { if (!audio.running) return; keys.setPointerCapture(e.pointerId); moveFinger(e.pointerId, e.target.closest('[data-note]')); };
keys.onpointermove = e => { if (fingers.has(e.pointerId)) moveFinger(e.pointerId, document.elementFromPoint(e.clientX, e.clientY)?.closest('#keys [data-note]') || null); };
keys.onpointerup = keys.onpointercancel = keys.onlostpointercapture = e => liftFinger(e.pointerId);
document.addEventListener('contextmenu', e => e.preventDefault());

// Scope
let scopeFrame = 0;
const animate = () => { scopeFrame = requestAnimationFrame(animate); if (audio.running) drawScope($('scope')); };
animate();

// Stress test: hold the name for two seconds
let hold = 0;
const name = $('name'), release = () => { clearTimeout(hold); name.classList.remove('holding'); };
name.onpointerdown = () => {
  name.classList.add('holding');
  hold = setTimeout(() => { release(); for (const id of [...fingers.keys()]) liftFinger(id); cancelAnimationFrame(scopeFrame); $('play').hidden = true; openStress(version); }, 2000);
};
name.onpointerup = name.onpointercancel = name.onpointerleave = release;
initStress({ onclose() { $('play').hidden = false; cancelAnimationFrame(scopeFrame); animate(); showState(); }, onstate: showState });

// Offline copy. A new version waits until the app is next opened, so it can never interrupt playing.
let waiting = null;
const askVersion = worker => new Promise(done => { const c = new MessageChannel(); c.port1.onmessage = e => done(e.data); worker.postMessage('version', [c.port2]); });
async function offline() {
  if (!('serviceWorker' in navigator)) { $('offline').textContent = 'This browser cannot keep an offline copy'; return; }
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    const found = () => { if (reg.waiting && reg.active) { waiting = reg.waiting; showState(); } };
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', found); });
    const { active } = await navigator.serviceWorker.ready;
    version = await askVersion(active);
    $('version').textContent = `Version ${version}`; $('offline').textContent = 'Ready to use offline'; document.body.classList.add('offline-ready');
    found();
  } catch { $('offline').textContent = navigator.onLine ? 'The offline copy could not be saved' : 'Connect once to save an offline copy'; }
}
$('update').onclick = () => { // only shown before switch-on
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting.postMessage('take over');
};

// Install
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); $('install').hidden = false;
  $('install').onclick = () => { $('install').hidden = true; e.prompt(); };
});
addEventListener('appinstalled', () => { $('install').hidden = true; });

showState(); offline();
