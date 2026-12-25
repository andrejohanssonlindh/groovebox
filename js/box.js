/* Ties the project to the audio engine: sends every change, records what is played, and keeps `live`,
   the engine's own account of where it is. The screens call these functions and read `live`. */
import { audio } from './audio.js';
import { canMove, CONTROLS } from './controls.js';
import * as P from './patterns.js';
import { newProject } from './patches.js';

let store = null;
const watchers = [], grabs = new Map();
export const live = { playing: false, step: -1, slots: [0, 0], queued: [-1, -1], steps: [-1, -1], borrowed: [false, false], peaks: [0, 0], recording: false, plain: false };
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

const send = m => audio.send(m);
const sendMutes = () => store.project.tracks.forEach((_, i) => send({ t: 'mute', track: i, on: !store.audible(i) }));
const sendMix = i => { const { level, pan, drive, duck, delay, reverb } = track(i); send({ t: 'mix', track: i, level, pan, drive, duck, delay, reverb }); };
const sendEffects = () => send({ t: 'effects', values: store.project.effects });
const sendClock = () => {
  const { bpm, swing, when, click, age } = store.project;
  send({ t: 'clock', bpm, swing, when, click, age, recording: live.recording });
  store.project.tracks.forEach((_, i) => send({ t: 'set', track: i, name: 'age', value: age }));
};
const sendPatch = i => send({ t: 'patch', track: i, values: track(i).patch });
const sendVariation = (i, slot) => send({ t: 'pattern', track: i, slot, pattern: track(i).variations[slot] });

function sendProject() {
  store.project.tracks.forEach((t, i) => { sendPatch(i); sendMix(i); for (let s = 0; s < P.SLOTS; s++) sendVariation(i, s); send({ t: 'jump', track: i, slot: t.slot }); });
  sendMutes(); sendEffects(); sendClock(); send({ t: 'plain', on: live.plain });
}

export function initBox(theStore) {
  store = theStore; live.slots = store.project.tracks.map(t => t.slot);
  store.on((kind, i, slot) => {
    if (kind === 'variation') sendVariation(i, slot);
    else if (kind === 'patch') sendPatch(i);
    else if (kind === 'mix') { sendMix(i); sendMutes(); }
    else if (kind === 'clock') sendClock();
    else if (kind === 'effects') sendEffects();
    else if (kind === 'jump') send({ t: 'jump', track: i, slot: track(i).slot });
    else if (kind === 'project') sendProject();
    tell(kind);
  });
  audio.onstart(sendProject); // a fresh engine knows nothing yet
  audio.onevent(m => {
    if (m.t === 'levels') { live.peaks = m.peaks; tell('levels'); }
    else if (m.t === 'recorded') recorded(m);
    else if (m.t === 'step') {
      const moved = m.slots.some((s, i) => s !== live.slots[i]);
      Object.assign(live, { playing: m.playing, step: m.step, slots: m.slots, queued: m.queued, steps: m.steps, borrowed: m.borrowed });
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
const nameOf = (i, slot) => `${track(i).type === 'drums' ? 'Drums' : 'Glöd'} ${P.LETTERS[slot]}`;

export function editPattern(i, label, fn, merge = null, slot = slotOf(i)) {
  const before = track(i).variations[slot], after = fn(before);
  if (after !== before) store.change(`${label}, ${nameOf(i, slot)}`, [{ kind: 'variation', track: i, slot, value: after }], merge);
}
export function branch(i) {
  const from = slotOf(i), pattern = patternOf(i), T = track(i);
  if (P.isEmpty(pattern)) return say('Nothing to branch', `${P.LETTERS[from]} is empty`);
  let to = -1;
  for (let k = 1; k < P.SLOTS && to < 0; k++) if (P.isEmpty(T.variations[(from + k) % P.SLOTS])) to = (from + k) % P.SLOTS;
  if (to < 0) return say('All 8 are in use', 'Clear one first');
  store.change(`Branch, ${nameOf(i, to)}`, [{ kind: 'variation', track: i, slot: to, value: P.copy(pattern) }, { kind: 'jump', track: i, value: to }]);
  say('Branched', `${P.LETTERS[from]} to ${P.LETTERS[to]}`);
}
let clipboard = null;
export const canPaste = i => clipboard?.type === track(i).type;
export function copyPattern(i) { const p = patternOf(i); if (P.isEmpty(p)) return say('Nothing to copy'); clipboard = { type: track(i).type, pattern: P.copy(p) }; say('Copied', nameOf(i, slotOf(i))); }
export function pastePattern(i) { if (canPaste(i)) { editPattern(i, 'Paste', () => P.copy(clipboard.pattern)); say('Pasted', nameOf(i, slotOf(i))); } }

// Mix
export function toggleMute(i) { const on = !track(i).muted; store.setMix(i, { muted: on }); say(track(i).type === 'drums' ? 'Drums' : 'Glöd', on ? 'Muted' : 'On'); }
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

function recorded(m) {
  const lap = Math.floor(live.step / ((track(m.track).variations[m.slot]?.bars || 1) * 16)), merge = `record ${m.track} ${m.slot} ${lap}`;
  const limit = track(m.track).type === 'drums' ? 8 : 3;
  editPattern(m.track, 'Recording', p => m.kind === 'note' ? P.addNote(p, m.step, m.note, limit) : P.holdNote(p, m.step, m.note, m.length), merge, m.slot);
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

export function undo() { const label = store.undo(); say(label ? 'Undid' : 'Nothing to undo', label || ''); }
export function redo() { const label = store.redo(); say(label ? 'Did again' : 'Nothing to redo', label || ''); }
export function newJam() {
  const fresh = newProject(), old = store.project;
  store.change('New jam', [{ kind: 'project', value: { ...fresh, bpm: old.bpm, swing: old.swing, age: old.age, when: old.when, effects: old.effects } }]);
}
