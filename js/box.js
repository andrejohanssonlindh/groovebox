/* Ties the project to the audio engine: sends every change, records what is played, and keeps `live`,
   the engine's own account of where it is. The screens call these functions and read `live`. */
import { audio } from './audio.js';
import { canMove, CONTROLS, TRACKS } from './controls.js';
import * as P from './patterns.js';
import { FACTORY, newProject } from './patches.js';
import { addSample, sampleOf } from './samples.js';
import { makeId } from './sampling.js';

let store = null;
const watchers = [], grabs = new Map();
const each = value => Array(newProject().tracks.length).fill(value);
export const live = { playing: false, step: -1, slots: each(0), queued: each(-1), steps: each(-1), scene: -1, borrowed: each(false), peaks: each(0), recording: false, plain: false };
export const watch = fn => watchers.push(fn);
const tell = what => watchers.forEach(fn => fn(what));

let readout = () => {};
export const onReadout = fn => { readout = fn; };
export const say = (label, value = '') => readout(label, value);

export const track = i => store.project.tracks[i];
export const project = () => store.project;
export const saved = () => store;
export const slotOf = i => live.slots[i];
export const patternOf = i => track(i).variations[live.slots[i]];

const send = (m, transfer) => audio.send(m, transfer);
const sendMutes = () => store.project.tracks.forEach((_, i) => send({ t: 'mute', track: i, on: !store.audible(i) }));
const sendMix = i => { const { level, pan, drive, duck, delay, reverb } = track(i); send({ t: 'mix', track: i, level, pan, drive, duck, delay, reverb }); };
const sendEffects = () => send({ t: 'effects', values: store.project.effects });
const sendClock = () => {
  const { bpm, swing, when, click, age } = store.project;
  send({ t: 'clock', bpm, swing, when, click, age, recording: live.recording });
  store.project.tracks.forEach((_, i) => send({ t: 'set', track: i, name: 'age', value: age }));
};
/* The engine gets its own copy of each sound, once, handed over without copying in the audio thread */
let sentSamples = new Set();
function sendPads(i) {
  const ids = track(i).samples.map(s => s && sampleOf(s.id) ? s.id : null);
  for (const id of new Set(ids)) if (id && !sentSamples.has(id)) { const { rate, channels, data } = sampleOf(id), own = data.slice(); send({ t: 'sample', id, sample: { rate, channels, data: own } }, [own.buffer]); }
  sentSamples = new Set(ids.filter(Boolean)); send({ t: 'pads', track: i, ids });
}
const sendPatch = i => send({ t: 'patch', track: i, values: track(i).patch });
const sendVariation = (i, slot) => send({ t: 'pattern', track: i, slot, pattern: track(i).variations[slot] });

function sendProject() {
  store.project.tracks.forEach((t, i) => { sendPatch(i); sendMix(i); if (t.samples) sendPads(i); for (let s = 0; s < P.SLOTS; s++) sendVariation(i, s); send({ t: 'jump', track: i, slot: t.slot }); });
  sendMutes(); sendEffects(); sendClock(); send({ t: 'plain', on: live.plain });
}

export function initBox(theStore) {
  store = theStore; live.slots = store.project.tracks.map(t => t.slot);
  store.on((kind, i, slot) => {
    if (kind === 'variation') sendVariation(i, slot);
    else if (kind === 'patch') sendPatch(i);
    else if (kind === 'pads') { sendPatch(i); sendPads(i); }
    else if (kind === 'mix') { sendMix(i); sendMutes(); }
    else if (kind === 'clock') sendClock();
    else if (kind === 'effects') sendEffects();
    else if (kind === 'jump') send({ t: 'jump', track: i, slot: track(i).slot });
    else if (kind === 'project') sendProject();
    tell(kind);
  });
  audio.onstart(() => { if (capture) { capture.done(null); capture = null; } sentSamples.clear(); sendProject(); }); // a fresh engine knows nothing yet
  audio.onevent(m => {
    if (m.t === 'levels') { live.peaks = m.peaks; tell('levels'); }
    else if (m.t === 'recorded') recorded(m);
    else if (m.t === 'scene') store.project.scenes[m.index]?.mutes.forEach((muted, i) => { if (track(i).muted !== muted || track(i).solo) store.setMix(i, { muted, solo: false }); });
    else if (m.t === 'capture') captureBegins(m);
    else if (m.t === 'heard') ear?.(m.block);
    else if (m.t === 'slice') captureSlice(m);
    else if (m.t === 'step') {
      const moved = m.slots.some((s, i) => s !== live.slots[i]);
      live.scene = m.scene; Object.assign(live, { playing: m.playing, step: m.step, slots: m.slots, queued: m.queued, steps: m.steps, borrowed: m.borrowed });
      m.slots.forEach((s, i) => { if (!m.borrowed[i] && track(i).slot !== s) { track(i).slot = s; store.dirty = true; } });
      if (live.recording && live.playing) for (const g of grabs.values()) if (g.moved) recordMove(g);
      if (moved) tell('slot');
      tell('step');
    }
  });
}

// Transport
export const play = on => { send({ t: 'play', on }); if (!on) setRecording(false); };
export const setRecording = on => { live.recording = on; sendClock(); tell('recording'); };
export const setClock = values => store.setClock(values);

// Variations
export const queue = (i, slot) => send({ t: 'queue', track: i, slot });
export const borrow = (i, slot) => send({ t: 'borrow', track: i, slot });
export const giveBack = i => send({ t: 'giveback', track: i });
const nameOf = (i, slot) => `${TRACKS[track(i).type].name} ${P.LETTERS[slot]}`;

export function editPattern(i, label, fn, merge = null, slot = slotOf(i)) {
  const before = track(i).variations[slot], after = fn(before);
  if (after !== before) store.change(`${label}, ${nameOf(i, slot)}`, [{ kind: 'variation', track: i, slot, value: after }], merge);
}
/* The next empty variation after this one, or -1 */
function freeSlot(i, from) { for (let k = 1; k < P.SLOTS; k++) if (P.isEmpty(track(i).variations[(from + k) % P.SLOTS])) return (from + k) % P.SLOTS; return -1; }
export function branch(i) {
  const from = slotOf(i), pattern = patternOf(i);
  if (P.isEmpty(pattern)) return say('Nothing to branch', `${P.LETTERS[from]} is empty`);
  const to = freeSlot(i, from);
  if (to < 0) return say('All 8 are in use', 'Clear one first');
  store.change(`Branch, ${nameOf(i, to)}`, [{ kind: 'variation', track: i, slot: to, value: P.copy(pattern) }, { kind: 'jump', track: i, value: to }]);
  say('Branched', `${P.LETTERS[from]} to ${P.LETTERS[to]}`);
}

// Scenes point at variations; they never copy them
const matches = s => s && s.pick.every((p, i) => p === live.slots[i]) && s.mutes.every((m, i) => m === track(i).muted) && !store.project.tracks.some(t => t.solo);
export const currentScene = () => store.project.scenes.findIndex(matches);
export const sceneNow = () => ({ pick: store.project.tracks.map((t, i) => live.borrowed[i] ? t.slot : live.slots[i]), mutes: store.project.tracks.map((_, i) => !store.audible(i)) });
export function launchScene(n) { const s = store.project.scenes[n]; if (s) send({ t: 'scene', index: n, picks: s.pick, mutes: s.mutes }); }
export function storeScene(n) { store.change(`Scene ${n + 1}`, [{ kind: 'scene', slot: n, value: sceneNow() }]); say('Stored', `Scene ${n + 1}`); }
export function clearScene(n) { store.change(`Clear scene ${n + 1}`, [{ kind: 'scene', slot: n, value: null }]); say('Cleared', `Scene ${n + 1}`); }
export function branchAll() {
  const T = store.project.tracks, now = sceneNow(), free = store.project.scenes.findIndex(s => !s), items = [];
  if (now.pick.every((s, i) => P.isEmpty(T[i].variations[s]))) return say('Nothing to branch');
  if (free < 0) return say('All 8 scenes are in use', 'Clear one first');
  for (let i = 0; i < T.length; i++) {
    const from = now.pick[i]; if (P.isEmpty(T[i].variations[from])) continue; // an empty track stays where it is
    const to = freeSlot(i, from); if (to < 0) return say(`${TRACKS[T[i].type].name}: all 8 in use`, 'Clear one first');
    now.pick[i] = to; items.push({ kind: 'variation', track: i, slot: to, value: P.copy(T[i].variations[from]) }, { kind: 'jump', track: i, value: to });
  }
  store.change(`Branch all, scene ${free + 1}`, [...items, { kind: 'scene', slot: free, value: now }]); say('Branched all', `Scene ${free + 1}`);
}
let clipboard = null;
export const canPaste = i => clipboard?.type === track(i).type;
export function copyPattern(i) { const p = patternOf(i); if (P.isEmpty(p)) return say('Nothing to copy'); clipboard = { type: track(i).type, pattern: P.copy(p) }; say('Copied', nameOf(i, slotOf(i))); }
export function pastePattern(i) { if (canPaste(i)) { editPattern(i, 'Paste', () => P.copy(clipboard.pattern)); say('Pasted', nameOf(i, slotOf(i))); } }

// Mix
export function toggleMute(i) { const on = !track(i).muted; store.setMix(i, { muted: on }); say(TRACKS[track(i).type].name, on ? 'Muted' : 'On'); }
export function toggleSolo(i) { store.setMix(i, { solo: !track(i).solo }); }
export const setMix = (i, values) => store.setMix(i, values);
export const setEffect = (name, value) => store.setEffects({ [name]: value });
/* Hold an effect on the whole mix. An amount of null lets go. */
export const perform = (name, amount) => send({ t: 'perform', name, amount });
/* Plays the jam without any effects, at the same loudness, until switched back */
export function setPlain(on) { live.plain = on; send({ t: 'plain', on }); tell('effects'); }

// Playing by hand
export const noteOn = (i, note, accent = 0) => { send({ t: 'on', track: i, note, accent }); };
export const noteOff = (i, note) => send({ t: 'off', track: i, note });
export const bend = (i, value) => send({ t: 'bend', track: i, value });

let lastChord = {};
function recorded(m) {
  const lap = Math.floor(live.step / ((track(m.track).variations[m.slot]?.bars || 1) * 16)), merge = `record ${m.track} ${m.slot} ${lap}`;
  const { type } = track(m.track), limit = TRACKS[type].most; if (m.kind === 'length' && type === 'drums') return;
  // A one-finger chord replaces what is in the step. Its notes arrive together, so only the first one clears it.
  const now = performance.now(), chord = type === 'poly' && store.project.chord !== 'single' && m.kind === 'note', at = `${m.slot} ${m.step}`, first = chord && !(lastChord.at === at && now - lastChord.time < 60);
  if (chord) lastChord = { at, time: now };
  editPattern(m.track, 'Recording', p => m.kind === 'note' ? first ? P.setChord(p, m.step, [m.note], false) : P.addNote(p, m.step, m.note, limit) : type === 'sampler' ? P.setLength(p, m.step, m.note, m.length) : P.holdNote(p, m.step, m.note, m.length), merge, m.slot);
}

// Sound. While recording, moving a knob writes into the variation and leaves the patch alone.
const movable = (i, name) => canMove(CONTROLS[track(i).type][name]);
export function grab(i, name) { grabs.set(`${i} ${name}`, { track: i, name, moved: false, id: Date.now() }); send({ t: 'grab', track: i, name, on: true }); }
export function letGo(i, name) { grabs.delete(`${i} ${name}`); send({ t: 'grab', track: i, name, on: false }); }
function recordMove(g) { const i = g.track, step = live.steps[i]; if (step >= 0) editPattern(i, 'Knob movement', p => P.setMotion(p, g.name, step, g.value), `move ${i} ${g.name} ${g.id}`); }
export function setControl(i, name, value) {
  const g = grabs.get(`${i} ${name}`);
  if (live.recording && live.playing && g && movable(i, name)) { g.moved = true; g.value = value; send({ t: 'touch', track: i, name, value }); recordMove(g); return; }
  const c = CONTROLS[track(i).type][name];
  store.change(c.label, [{ kind: 'patch', track: i, value: { values: { ...track(i).patch, [name]: value }, name: track(i).patchName } }], `patch ${i} ${name}`);
}
/* What a control is at right now, recorded movement included */
export function valueNow(i, name) {
  const g = grabs.get(`${i} ${name}`); if (g?.moved) return g.value;
  const lane = live.playing && !g ? patternOf(i)?.motion[name] : null, v = lane?.[live.steps[i]];
  return v ?? track(i).patch[name];
}
export function loadPatch(i, patch) {
  store.change(`Sound ${patch.name}`, [{ kind: 'patch', track: i, value: { values: { ...track(i).patch, ...patch.values }, name: patch.name } }]);
  say(patch.name);
}

// Capture: the engine hands over what it has kept, slice by slice
let capture = null;
/* bars: how many whole bars to cut, or 0 for everything kept. Resolves to { slices, rate, seconds }, or null when there is nothing. */
export function captureMix(bars = 0) {
  if (capture) return Promise.resolve(null);
  return new Promise(done => { capture = { slices: [], done, rate: 0, length: 0 }; send({ t: 'capture', bars }); });
}
function captureBegins(m) { if (!capture) return; capture.rate = m.rate; capture.length = m.length; if (m.length < 1) { capture.done(null); capture = null; } }
function captureSlice(m) { if (!capture) return; capture.slices.push(m.slice); if (m.last) { const { slices, rate, length, done } = capture; capture = null; done({ slices, rate, seconds: length / rate }); } }

/* Puts another jam in place of this one. Undo brings the old one back. */
export function openProject(project, patches = []) {
  store.addPatches(patches); store.change('Open backup', [{ kind: 'project', value: project }]);
}

// Pads. Recorded sound is never changed; a pad only says which part of it to play, and how.
const padDefaults = pad => Object.fromEntries(Object.entries(FACTORY.sampler[0].values).filter(([k]) => k.startsWith(`pad${pad + 1}.`)));
/* places: [{ pad, sample: { id, name } or null, values }] */
function setPads(i, label, places) {
  const t = track(i), samples = [...t.samples], patch = { ...t.patch };
  for (const { pad, sample, values = {} } of places) { samples[pad] = sample; Object.assign(patch, padDefaults(pad)); for (const f in values) patch[`pad${pad + 1}.${f}`] = values[f]; }
  store.change(label, [{ kind: 'pads', track: i, value: { samples, patch } }]);
}
export function putSample(i, pad, name, sample, values) {
  const id = makeId(); addSample(id, sample).then(ok => { if (!ok) say('Not saved', 'The phone is out of space'); });
  setPads(i, `${name} on pad ${pad + 1}`, [{ pad, sample: { id, name }, values }]);
}
export const clearPad = (i, pad) => setPads(i, `Clear pad ${pad + 1}`, [{ pad, sample: null }]);
/* Spreads parts of one pad's sound over that pad and the ones after it */
export function slicePad(i, pad, parts) {
  const t = track(i), { id, name } = t.samples[pad], kept = Object.fromEntries(['tune', 'tone', 'decay', 'level', 'back'].map(f => [f, t.patch[`pad${pad + 1}.${f}`]]));
  setPads(i, 'Slice', parts.slice(0, t.samples.length - pad).map(([start, end], k) => ({ pad: pad + k, sample: { id, name: `${name.replace(/ \d+$/, '')} ${k + 1}` }, values: { ...kept, start, end } })));
}
let ear = null;
/* What the microphone hears, in short blocks, until the returned function is called */
export const listen = fn => { ear = fn; return () => { if (ear === fn) ear = null; }; };
/* Quiet for a recording: the music is only turned down, and runs on underneath */
export const hush = on => send({ t: 'hush', on });

export function undo() { const label = store.undo(); say(label ? 'Undid' : 'Nothing to undo', label || ''); }
export function redo() { const label = store.redo(); say(label ? 'Did again' : 'Nothing to redo', label || ''); }
export function newJam() {
  const fresh = newProject(), old = store.project;
  store.change('New jam', [{ kind: 'project', value: { ...fresh, bpm: old.bpm, swing: old.swing, age: old.age, when: old.when, key: old.key, scale: old.scale, lock: old.lock, chord: old.chord, effects: old.effects, tracks: fresh.tracks } }]);
}
