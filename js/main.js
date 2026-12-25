/* Start-up and everything that is always on screen: transport, readout, the way to each page, and sheets. */
import { audio } from './audio.js';
import { keepAwake } from './awake.js';
import * as box from './box.js';
import { backup, download, fileName, readBackup, wav } from './files.js';
import { addSample, loadSamples, sampleOf } from './samples.js';
import { loadSaved, startSaving } from './saving.js';
import { drawScope } from './scope.js';
import { newProject } from './patches.js';
import { Store } from './store.js';
import { initStress, openStress } from './stress.js';
import { buzz, choices, h, icon, pressed, tapOrHold } from './ui/dom.js';
import { addSheet } from './ui/add.js';
import { makeJam } from './ui/jam.js';
import { keyName, keySheet } from './ui/key.js';
import { makeKnob } from './ui/knob.js';
import { makeMix } from './ui/mix.js';
import { makeTrackPage } from './ui/track.js';

const $ = id => document.getElementById(id);
const { live } = box;

// The project. If the saved one cannot be read, the box still starts, and nothing is written over it.
let saved = null, readable = true;
try { saved = await loadSaved(); } catch { readable = false; }
const store = new Store(saved?.project || newProject(), saved?.userPatches);
try { await loadSamples(store.project.tracks.flatMap(t => (t.samples || []).filter(Boolean).map(s => s.id)), !!saved?.tidy); } catch { readable = false; }
box.initBox(store);
const problem = on => { $('unsaved').hidden = !on; };
if (readable) startSaving(store, problem); else problem(true);

// Transport
const PLAY = '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>', STOP = '<path d="M6 6h12v12H6z" fill="currentColor"/>';
const playing = $('playing'), record = $('record'), tempo = $('tempo');
$('undo').append(icon('<path d="M9 5 4.5 9.5 9 14M5 9.5h9a5.5 5.5 0 0 1 0 11h-3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'));
record.append(icon('<circle cx="12" cy="12" r="6.5" fill="currentColor"/>'));
$('capture').append(icon('<path d="M12 4v10m-4.5-4L12 14.5 16.5 10M5 15v4.5h14V15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'));
$('menu').append(icon('<path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'));
playing.onclick = () => { box.play(!live.playing); buzz(8); };
record.onclick = () => { const on = !live.recording; if (on && !live.playing) box.play(true); box.setRecording(on); box.say('Record', on ? 'Play, or turn a knob' : 'Off'); };
tapOrHold($('undo'), { tap: box.undo, hold: box.redo, ms: 450 });

// Capture: a tap saves everything kept, holding offers exact bars
const length = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
async function capture(bars = 0) {
  $('capture').classList.add('busy'); box.say('Capture', 'Saving');
  const got = await box.captureMix(bars); $('capture').classList.remove('busy');
  if (!got) return box.say('Capture', 'Nothing yet, play first');
  buzz(12); const ok = await download(wav(got), fileName(bars ? `${bars} bar${bars > 1 ? 's' : ''}` : 'jam', 'wav')); box.say(ok ? 'Saved to Downloads' : 'Not saved', length(got.seconds));
}
tapOrHold($('capture'), { tap: () => capture(), hold: () => openSheet(captureSheet()), ms: 380 });
function captureSheet() {
  const b = (label, bars) => h('button', { type: 'button', onclick: () => { closeSheet(); capture(bars); } }, label);
  return { el: h('div', { class: 'tools' }, h('h2', {}, 'Capture'), h('p', {}, 'Saves what you just played as a WAV file. Bars are cut on the bar line, ready to loop.'), h('div', { class: 'toolgrid' }, b('Last bar', 1), b('Last 2 bars', 2), b('Last 4 bars', 4), b('Last 8 bars', 8), b('Last 16 bars', 16), b('Last 4 minutes', 0))) };
}

// Backup
const picker = h('input', { type: 'file', hidden: true, 'aria-label': 'Backup file' }); document.body.append(picker);
picker.onchange = async () => {
  const file = picker.files[0]; picker.value = ''; if (!file) return;
  const read = file.size < 4e8 ? readBackup(await file.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
  if (!read) return box.say('Could not open it', 'Not a Härd backup');
  const kept = await Promise.all([...read.sounds].map(([id, s]) => addSample(id, s)));
  box.openProject(read.project, read.userPatches); closeSheet(); box.say(kept.includes(false) ? 'Opened, but not all sounds could be saved' : 'Opened', 'Undo brings the old jam back');
};

// Tempo: drag for quick changes, tap for the whole sheet
const setTempo = v => { v = Math.round(Math.max(40, Math.min(220, v))); if (v !== store.project.bpm) box.setClock({ bpm: v }); box.say('Tempo', `${v} bpm`); };
let drag = null;
tempo.onpointerdown = e => { drag = { id: e.pointerId, y: e.clientY, from: store.project.bpm, moved: false }; tempo.setPointerCapture(e.pointerId); };
tempo.onpointermove = e => { if (drag?.id !== e.pointerId) return; const d = drag.y - e.clientY; if (Math.abs(d) > 5) drag.moved = true; if (drag.moved) setTempo(drag.from + d / 4); };
tempo.onpointerup = tempo.onpointercancel = e => { if (drag?.id !== e.pointerId) return; const { moved } = drag; drag = null; if (!moved && e.type === 'pointerup') openSheet(tempoSheet()); };
tempo.onkeydown = e => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); setTempo(store.project.bpm + d); } else if (e.key === 'Enter') openSheet(tempoSheet()); };

// Readout: the scope, until there is a value to show
let sayUntil = 0;
box.onReadout((label, value) => { $('say-label').textContent = label; $('say-value').textContent = value; $('readout').classList.add('saying'); sayUntil = performance.now() + 1500; });

// Pages. Jam and Mix are the whole box; every other page is one track, in that track's colour.
let place = 'jam', shownId = null, current = null, made = {}, chips = [];
const wholes = { jam: 'Jam', mix: 'Mix' }, places = $('places');
const makers = { jam: () => makeJam(openSheet, go), mix: makeMix };
function go(where) {
  if (where === 'add') return openSheet(addSheet(go));
  if (sheet) closeSheet(); place = where; showPage();
}
function showPlaces() {
  const whole = Object.entries(wholes).map(([id, name]) => { const b = h('button', { type: 'button', class: 'whole', onclick: () => go(id) }, name); b.place = id; return b; });
  chips = store.project.tracks.map((t, i) => { const lamp = h('i'), b = h('button', { type: 'button', class: `chip hue${t.colour}` }, lamp, box.titleOf(i)); Object.assign(b, { lamp, place: i }); tapOrHold(b, { tap: () => go(i), hold: () => box.toggleMute(i), ms: 380 }); return b; });
  places.replaceChildren(h('div', { class: 'wholes' }, whole), h('div', { class: 'chips' }, chips, h('button', { type: 'button', class: 'more', 'aria-label': 'Add a track', hidden: box.isFull() || !chips.length, onclick: () => go('add') }, '+')));
  showMutes();
}
function showPage() {
  const page = makers[place] ? place : store.project.tracks[place].id; shownId = page;
  current?.hide?.(); current = made[page] ||= (makers[place] || (() => makeTrackPage(place, openSheet, go)))();
  $('stage').replaceChildren(current.el); $('box').className = makers[place] ? '' : `one hue${store.project.tracks[place].colour}`; current.show();
  for (const b of places.querySelectorAll('button')) { const on = b.place === place; b.setAttribute('aria-current', on ? 'page' : 'false'); if (on && b.lamp) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
/* Tracks were added, removed or swapped: every page is made afresh, and the one on screen stays if its track does */
function showTracks() {
  made = {}; current?.hide?.(); current = null; showPlaces();
  if (!makers[place]) { const at = store.project.tracks.findIndex(t => t.id === shownId); if (at >= 0) place = at; else if (!store.project.tracks[place] || !swapped()) place = 'jam'; }
  ids = store.project.tracks.map(t => t.id); showPage();
}
let ids = store.project.tracks.map(t => t.id);
const swapped = () => ids.length === store.project.tracks.length && ids[place] === shownId; // another instrument in the same place
addEventListener('resize', () => current?.show());

// Sheets slide over the lower part and never stop anything
let sheet = null;
function openSheet(s) { sheet?.close?.(); sheet = s; $('sheet-body').replaceChildren(s.el); $('sheet').hidden = false; $('shade').hidden = false; $('sheet-close').focus({ preventScroll: true }); }
function closeSheet() { sheet?.close?.(); sheet = null; $('sheet').hidden = $('shade').hidden = true; }
$('shade').onclick = $('sheet-close').onclick = closeSheet;
document.addEventListener('close-sheet', closeSheet);
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); playing.click(); } });

function tempoSheet() {
  const p = () => store.project, value = h('output'); let taps = [];
  const tapIt = () => {
    const now = performance.now(); if (taps.length && now - taps.at(-1) > 2000) taps = [];
    taps.push(now); taps = taps.slice(-6);
    if (taps.length > 2) setTempo(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1))); else box.say('Tap', 'Keep going');
  };
  const swing = makeKnob({ label: 'Swing', read: v => `${Math.round(v * 100)}%`, get: () => p().swing, set: v => box.setClock({ swing: v }), reset: () => 0, say: box.say });
  const when = choices('When a variation takes over', [['now', 'Now'], ['beat', 'Next beat'], ['bar', 'Next bar'], ['end', 'Pattern end']], v => box.setClock({ when: v }));
  const click = h('button', { type: 'button', class: 'flip', onclick: () => box.setClock({ click: !p().click }) }, 'Metronome');
  const key = h('button', { type: 'button', class: 'flip', onclick: () => openSheet(keySheet()) });
  const el = h('div', { class: 'tools' }, h('h2', {}, 'Tempo'),
    h('div', { class: 'temporow' }, h('button', { type: 'button', 'aria-label': 'Slower', onclick: () => setTempo(p().bpm - 1) }, '−'), value, h('button', { type: 'button', 'aria-label': 'Faster', onclick: () => setTempo(p().bpm + 1) }, '+'), h('button', { type: 'button', class: 'strong', onpointerdown: tapIt }, 'Tap')),
    h('div', { class: 'temporow' }, swing, click, key), h('p', {}, 'Variations and scenes take over on'), when);
  const show = () => { value.textContent = `${p().bpm} bpm`; swing.show(); when.show(p().when); pressed(click, p().click); key.textContent = keyName(); };
  show(); return { el, show };
}

function boxSheet() {
  const line = h('p', { role: 'status' }), update = h('p', { hidden: !waiting }, 'A new version is ready. It takes over the next time you open Härd.');
  const el = h('div', { class: 'tools' }, h('h2', {}, 'Härd'), line, update,
    h('div', { class: 'toolgrid two' },
      h('button', { type: 'button', onclick: () => { closeSheet(); box.newJam(); box.say('New jam', 'Undo brings the old one back'); } }, 'New jam'),
      h('button', { type: 'button', onclick: () => { closeSheet(); box.newJam(true); box.say('Example jam', 'Undo brings yours back'); } }, 'Example jam'),
      h('button', { type: 'button', onclick: () => { download(backup(store, sampleOf), fileName('backup', 'hard')).then(ok => box.say(ok ? 'Saved to Downloads' : 'Not saved', 'Backup')); } }, 'Back up this jam'),
      h('button', { type: 'button', onclick: () => picker.click() }, 'Open a backup'),
      h('button', { type: 'button', onclick: () => { closeSheet(); box.play(false); $('box').hidden = true; openStress(version); } }, 'Stress test'),
      installer ? h('button', { type: 'button', onclick: install }, 'Install') : null));
  const show = () => { line.textContent = `${offlineText}. Version ${version}.`; };
  show(); return { el, show };
}
$('menu').onclick = () => openSheet(boxSheet());

// What changes on screen when something happens
const showTransport = () => {
  playing.replaceChildren(icon(live.playing ? STOP : PLAY)); playing.setAttribute('aria-label', live.playing ? 'Stop' : 'Play');
  playing.classList.toggle('on', live.playing); pressed(record, live.recording); keepAwake('groove', live.playing);
};
const showTempo = () => { tempo.querySelector('b').textContent = store.project.bpm; };
const showMutes = () => chips.forEach((b, i) => { const m = !store.audible(i); b.classList.toggle('silent', m); b.setAttribute('aria-label', `${box.titleOf(i)}${m ? ', muted' : ''}`); });
let wasPlaying = null;
box.watch(what => {
  if (what === 'levels') { chips.forEach((b, i) => { b.lamp.style.opacity = Math.min(1, live.peaks[i] * 2.2); }); return; }
  if (what === 'recording' || (what === 'step' && live.playing !== wasPlaying)) { wasPlaying = live.playing; showTransport(); }
  if (what === 'step' && live.playing) { playing.style.setProperty('--beat', live.step % 4 === 0 ? 1 : .55); }
  if (what === 'clock' || what === 'project') showTempo();
  if (what === 'mix') showMutes();
  if (what === 'tracks' || what === 'project') showTracks();
  if (what === 'project' || what === 'patches') sheet?.show?.();
  if (what === 'clock' || what === 'variation' || what === 'slot') sheet?.show?.();
  current?.update(what);
});
const animate = now => {
  requestAnimationFrame(animate);
  if (sayUntil && now > sayUntil) { sayUntil = 0; $('readout').classList.remove('saying'); }
  if (audio.running && !$('box').hidden) drawScope($('scope'));
};

// Switch-on
function showState() {
  $('start').hidden = audio.running || !$('stress').hidden;
  $('power').textContent = audio.started ? 'Tap to bring the sound back' : 'Switch on';
  $('update').hidden = !waiting || audio.started;
}
$('power').onclick = async () => {
  $('power').disabled = true;
  try { await audio.start(); $('problem').hidden = true; } catch { $('problem').hidden = false; }
  $('power').disabled = false; showState();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.wake(); });
document.addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
const stressListeners = [];
audio.onstate(() => { showState(); stressListeners.forEach(fn => fn()); });
initStress({ onclose() { $('box').hidden = false; showState(); current.show(); }, onstate: fn => stressListeners.push(fn) });

const trial = !!globalThis.claude; // opened inside the Claude app, to try out
// Offline copy. A new version waits until the app is next opened, so it can never interrupt playing.
let waiting = null, version = 'online', offlineText = 'Saving an offline copy';
const offlineSays = text => { offlineText = text; $('offline').textContent = text; sheet?.show?.(); };
const askVersion = worker => new Promise(done => { const c = new MessageChannel(); c.port1.onmessage = e => done(e.data); worker.postMessage('version', [c.port2]); });
async function offline() {
  if (trial) return offlineSays('A version to try out. It needs a connection, and has its own jam');
  if (!('serviceWorker' in navigator)) return offlineSays('This browser cannot keep an offline copy');
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    const found = () => { if (reg.waiting && reg.active) { waiting = reg.waiting; $('menu').classList.add('news'); showState(); } };
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', found); });
    const { active } = await navigator.serviceWorker.ready;
    version = await askVersion(active);
    $('version').textContent = `Version ${version}`; offlineSays('Ready to use offline'); document.body.classList.add('offline-ready');
    found();
    // Look for a new version when the app is brought back, not only when it is opened afresh
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  } catch { offlineSays(navigator.onLine ? 'The offline copy could not be saved' : 'Connect once to save an offline copy'); }
}
$('update').onclick = () => { // only shown before switch-on
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting.postMessage('take over');
};

// Install
let installer = null;
const install = () => { installer?.prompt(); installer = null; $('install').hidden = true; };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { installer = null; $('install').hidden = true; });
$('install').onclick = install;

showTransport(); showTempo(); showPlaces(); showPage(); showState(); offline(); requestAnimationFrame(animate);
document.fonts.ready.then(() => current.show());
