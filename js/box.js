/* Ties the project to the audio engine: sends every change, records what is played, and keeps `live`,
   the engine's own account of where it is. The screens call these functions and read `live`. */
import { audio } from './audio.js';
import { MOST_LFOS, parentOf, RATE } from '../audio/lfo.js';
import { canMove, controlOf, CONTROLS, fullName, groupOf, hasChords, isWave, mostOf, settingsOf, TRACKS, targetOf } from './controls.js';
import { memoryOf } from '../audio/own.js';
import * as P from './patterns.js';
import { tablesOf } from '../audio/waves.js';
import { eachInPatch, eachWave, MOST_WAVES, newId, sameSound, setKnown, waveOf } from './waves.js';
import { ARP_AT_FIRST, FACTORY, hasGroove, makeTrack, MOST_TRACKS, newProject, pipesOf, unshaped } from './patches.js';
import { PAD_FIELDS, padOf } from '../audio/instruments/sampler.js';
import { addSample, sampleOf } from './samples.js';
import { findNote, makeId, marksOf } from './sampling.js';

let store = null;
const watchers = [], grabs = new Map();
export const live = { playing: false, step: -1, slots: [], queued: [], steps: [], scene: -1, borrowed: [], peaks: [], waves: null, mixWaves: null, recording: false, plain: false, tempo: 0 }; // tempo: that of the box that is being followed, or 0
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
const sendMix = i => { const { level, pan, drive, duck, delay, reverb, glitch, filter, chorus } = track(i); send({ t: 'mix', track: i, level, pan, drive, duck, delay, reverb, glitch, filter, chorus }); sendRoute(i); sendOwn(i); sendArp(i); };
const sendArp = i => { if (hasChords(track(i).type)) send({ t: 'arp', track: i, ...arpOf(i) }); };
/* Other gear, as midi.js has it: who sets the tempo, and where a track is sent, or null for nowhere */
let sync = 'own', routeOf = () => null, gear = () => {};
const sendRoute = i => { const r = routeOf(track(i).midi); send({ t: 'route', track: i, channel: r ? r.channel : 0, way: r?.way || 'standard', here: r ? r.here !== false : true, port: r?.port || 0 }); };
export function setGear(leads, route) { if (sync === 'follow' && leads !== sync) keepTempo(); sync = leads; routeOf = route; sendClock(); store.project.tracks.forEach((_, i) => sendRoute(i)); }
/* Keys that play other gear only, as side.js has them. An accent of null lets go. */
let sideNow = null;
export const setSide = v => { sideNow = v; send({ t: 'side', ...v }); };
export const sideNote = (note, accent) => send({ t: 'sidenote', note, accent });
export const onGear = fn => { gear = fn; };
export const tick = at => send({ t: 'tick', at });
export const other = (does, step = null) => send({ t: 'other', does, step });
export const setRoute = (i, midi) => store.setMix(i, { midi });
/* When the other box falls silent, the jam goes on at the tempo it had */
function keepTempo() { if (live.tempo) { const bpm = Math.round(Math.max(40, Math.min(220, live.tempo))); live.tempo = 0; if (bpm !== store.project.bpm) store.setClock({ bpm }); } }
/* The effects a track has to itself. The memory they need is made here and handed over, as making it would hold up the audio thread. */
const sentOwn = new Set();
function sendOwn(i) {
  const { id, own = [], fx = {} } = track(i), memory = {}, hand = []; if (!audio.sampleRate) return;
  for (const u of own) { const key = `${id} ${u}`, size = memoryOf(u, audio.sampleRate); if (!size || sentOwn.has(key)) continue; sentOwn.add(key); memory[u] = [new Float32Array(size), new Float32Array(size)]; hand.push(memory[u][0].buffer, memory[u][1].buffer); }
  send({ t: 'patch', track: i, values: Object.fromEntries(Object.entries(fx).map(([k, v]) => [`fx.${k}`, v])) }); send({ t: 'own', track: i, list: own, memory }, hand);
}
const sendEffects = () => send({ t: 'effects', values: store.project.effects });
const sendClock = () => {
  const { bpm, swing, when, click, age } = store.project;
  send({ t: 'clock', bpm, swing, when, click, age, sync, recording: live.recording });
  store.project.tracks.forEach((_, i) => send({ t: 'set', track: i, name: 'age', value: age }));
};
/* The engine gets its own copy of each sound, once, handed over without copying in the audio thread */
let sentSamples = new Set(); const padIds = new Map(); // by track
function sendPads(i) {
  const ids = track(i).samples.map(s => s && sampleOf(s.id) ? s.id : null);
  for (const id of new Set(ids)) if (id && !sentSamples.has(id)) { const s = sampleOf(id), { rate, channels, data } = s, own = data.slice(), marks = marksOf(s); send({ t: 'sample', id, sample: { rate, channels, data: own, marks } }, [own.buffer, marks.buffer]); }
  padIds.set(track(i).id, ids); keepSamples(); send({ t: 'pads', track: i, ids });
}
const keepSamples = () => { for (const id of padIds.keys()) if (!store.project.tracks.some(t => t.id === id)) padIds.delete(id); sentSamples = new Set([...padIds.values()].flat().filter(Boolean)); }; // as the engine does
/* The engine only gets the designed waves that the jam uses, ahead of whatever uses them. One that was removed is taken away there too. */
const sentWaves = new Map();
function sendWaves() {
  const used = new Set(); eachWave(store.project, isWave, (at, k) => used.add(at[k]));
  for (const id of used) { const w = waveOf(id); if (sentWaves.get(id) === w || (!w && !sentWaves.has(id))) continue; if (w) sentWaves.set(id, w); else sentWaves.delete(id); const tables = w && tablesOf(w); send({ t: 'wave', id, tables }, tables ? [tables.buffer] : []); }
}
const sendPatch = i => send({ t: 'patch', track: i, values: track(i).patch });
const sendLfos = i => send({ t: 'lfos', track: i ?? undefined, list: lfosAt(i).map(l => { const { low, high } = targetOf(kindAt(i), l.to); return { ...l, low, high }; }) });
const sendVariation = (i, slot) => send({ t: 'pattern', track: i, slot, pattern: track(i).variations[slot] });

function sendTrack(t, i) { sendPatch(i); sendMix(i); sendLfos(i); if (t.samples) sendPads(i); for (let s = 0; s < P.SLOTS; s++) sendVariation(i, s); send({ t: 'jump', track: i, slot: t.slot }); }
/* Tells the engine which tracks there are. The ones it already has play on; only new ones are sent in full. */
let known = [], rev = 0;
function sendTracks() {
  const { tracks } = store.project, was = tracks.map(t => known.indexOf(t.id)), of = (list, none) => was.map((k, i) => k < 0 ? none(tracks[i]) : list[k]);
  known = tracks.map(t => t.id); grabs.clear(); keepSamples(); for (const key of sentOwn) if (!known.includes(key.split(' ')[0])) sentOwn.delete(key);
  Object.assign(live, { slots: of(live.slots, t => t.slot), queued: of(live.queued, () => -1), steps: of(live.steps, () => -1), borrowed: of(live.borrowed, () => false), peaks: of(live.peaks, () => 0) });
  send({ t: 'tracks', rev: ++rev, list: tracks.map(({ id, type }) => ({ id, type })) });
  tracks.forEach((t, i) => { if (was[i] < 0) sendTrack(t, i); });
  sendMutes(); store.project.tracks.forEach((_, i) => send({ t: 'set', track: i, name: 'age', value: store.project.age }));
}
function sendProject() {
  const had = known; sendTracks(); store.project.tracks.forEach((t, i) => { if (had.includes(t.id)) sendTrack(t, i); });
  sendMutes(); sendEffects(); sendLfos(null); sendClock(); send({ t: 'plain', on: live.plain }); if (sideNow) setSide(sideNow);
}

export function initBox(theStore) {
  store = theStore; setKnown(store.waves); sendTracks(); known = []; // the engine is not there yet: this only sets up `live`
  store.on((kind, i, slot) => {
    if (kind === 'waves') setKnown(store.waves);
    if (['waves', 'variation', 'patch', 'lfos', 'project', 'tracks'].includes(kind)) sendWaves();
    if (kind === 'variation') sendVariation(i, slot);
    else if (kind === 'patch') sendPatch(i);
    else if (kind === 'lfos') sendLfos(i);
    else if (kind === 'pads') { sendPatch(i); sendPads(i); }
    else if (kind === 'mix') { sendMix(i); sendMutes(); }
    else if (kind === 'clock') sendClock();
    else if (kind === 'effects') sendEffects();
    else if (kind === 'jump') send({ t: 'jump', track: i, slot: track(i).slot });
    else if (kind === 'project') sendProject();
    else if (kind === 'tracks') sendTracks();
    tell(kind);
  });
  audio.onstart(() => { if (capture) { capture.done(null); capture = null; } known = []; padIds.clear(); sentSamples.clear(); sentOwn.clear(); sentWaves.clear(); sendWaves(); sendProject(); }); // a fresh engine knows nothing yet
  audio.onevent(m => {
    if (m.rev !== undefined && m.rev !== rev) return; // from before a track was added or removed
    if (m.t === 'levels') { live.peaks = m.peaks; live.waves = m.waves; live.mixWaves = m.mixWaves; tell('levels'); }
    else if (m.t === 'recorded') recorded(m);
    else if (m.t === 'midi') gear(m);
    else if (m.t === 'tempo') { if (m.bpm) live.tempo = m.bpm; else keepTempo(); tell('tempo'); gear(m); }
    else if (m.t === 'scene') store.project.scenes[m.index]?.mutes.forEach((muted, i) => { if (track(i).muted !== muted || track(i).solo) store.setMix(i, { muted, solo: false }); });
    else if (m.t === 'capture') captureBegins(m);
    else if (m.t === 'listened') heardOut();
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
export const setName = name => store.setName(name);

// Variations
export const queue = (i, slot) => send({ t: 'queue', track: i, slot });
export const borrow = (i, slot) => send({ t: 'borrow', track: i, slot });
export const giveBack = i => send({ t: 'giveback', track: i });
/* What a track is called: its instrument, with a number from the second one on */
export function titleOf(i) { const { type } = track(i), nth = store.project.tracks.slice(0, i + 1).filter(t => t.type === type).length; return TRACKS[type].name + (nth > 1 ? ` ${nth}` : ''); }
const nameOf = (i, slot) => `${titleOf(i)} ${P.LETTERS[slot]}`;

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
  say(`${P.LETTERS[from]} copied to ${P.LETTERS[to]}`, 'Change it freely');
}
/* Moves to an empty variation without copying anything */
export function startEmpty(i) {
  const from = slotOf(i), to = freeSlot(i, from); if (P.isEmpty(patternOf(i))) return;
  if (to < 0) return say('All 8 are in use', 'Clear one first');
  store.change(`Empty variation, ${nameOf(i, to)}`, [{ kind: 'jump', track: i, value: to }]); say(P.LETTERS[to], 'Empty');
}

/* Takes away the variation that plays and moves to the nearest one before it, or else after it. Scenes that used it follow along. */
export const canRemove = i => track(i).variations.some(p => !P.isEmpty(p));
export function removeVariation(i) {
  const from = slotOf(i), used = k => k !== from && !P.isEmpty(track(i).variations[k]), all = [...Array(P.SLOTS).keys()]; if (live.borrowed[i] || !canRemove(i)) return;
  const to = all.slice(0, from).reverse().find(used) ?? all.find(used) ?? from;
  const scenes = store.project.scenes.flatMap((s, n) => s && s.pick[i] === from && to !== from ? [{ kind: 'scene', slot: n, value: { ...s, pick: s.pick.map((p, k) => k === i ? to : p) } }] : []);
  store.change(`Remove ${nameOf(i, from)}`, [...(to !== from ? [{ kind: 'jump', track: i, value: to }] : []), { kind: 'variation', track: i, slot: from, value: null }, ...scenes]); say(`${nameOf(i, from)} removed`, 'Undo brings it back');
}

// Tracks. Undo brings a removed one back with everything on it.
const freeColour = () => { for (let c = 0; c < MOST_TRACKS; c++) if (!store.project.tracks.some(t => t.colour === c)) return c; return 0; };
const setTracks = (label, tracks, scene) => store.change(label, [{ kind: 'tracks', value: { tracks, scenes: store.project.scenes.map(s => s && scene(s)) } }]);
const join = (label, t, pick, muted) => { setTracks(label, [...store.project.tracks, t], s => ({ pick: [...s.pick, pick(s)], mutes: [...s.mutes, muted(s)] })); return store.project.tracks.length - 1; };
export const isFull = () => store.project.tracks.length >= MOST_TRACKS;
/* Older scenes were stored without the new track, so it is silent in them. Returns its place, or -1. */
export function addTrack(type, groove = false) {
  if (isFull()) { say('All 8 tracks are in use', 'Remove one first'); return -1; }
  const nth = store.project.tracks.filter(t => t.type === type).length; // a second one gets another groove
  const at = join(`Add ${TRACKS[type].name}`, makeTrack(type, freeColour(), groove && hasGroove(type) ? 1 : 0, nth), () => 0, () => true); say(titleOf(at), 'Added'); return at;
}
export function copyTrack(i) {
  if (isFull()) { say('All 8 tracks are in use', 'Remove one first'); return -1; }
  const at = join(`Copy ${titleOf(i)}`, { ...structuredClone(track(i)), id: makeId(), colour: freeColour(), solo: false }, s => s.pick[i], s => s.mutes[i]); say(titleOf(at), 'Copied'); return at;
}
export function removeTrack(i) {
  const name = titleOf(i), without = list => list.filter((_, k) => k !== i);
  setTracks(`Remove ${name}`, without(store.project.tracks), s => ({ pick: without(s.pick), mutes: without(s.mutes) })); say(`${name} removed`, 'Undo brings it back');
}
/* Another instrument plays the same track. Notes move over between the synths; drum hits and pads mean something else, so they do not. */
export function swapInstrument(i, type) {
  const was = track(i); if (was.type === type) return;
  const fits = !TRACKS[was.type].rows && !TRACKS[type].rows, arp = fits && was.arp, most = mostOf({ type, arp }), { level, pan, muted, solo, own = [], fx = {}, midi } = was;
  const variations = was.variations.map(p => p && fits ? { bars: p.bars, steps: p.steps.map(s => ({ tie: s.tie, notes: s.notes.slice(-most) })), motion: {} } : null);
  setTracks(`Swap to ${TRACKS[type].name}`, store.project.tracks.map((t, k) => k === i ? { ...makeTrack(type, was.colour), level, pan, muted, solo, own, fx, ...(midi && { midi }), slot: live.slots[i], variations, ...(fits && was.chord && hasChords(type) && { chord: was.chord }), ...(arp && { arp }) } : t), s => s);
  say(TRACKS[type].name, fits ? 'Plays the same notes' : 'Undo brings the old one back');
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
/* The same for some steps. sound: the drum or pad they are about, or null for all of a step. A drum or pad can be put on another one, and a synth's notes on another synth. */
const rowIn = (type, n) => n % TRACKS[type].rows;
let taken = null; const isSynth = i => !TRACKS[track(i).type].rows;
export const canPut = i => !!taken && (taken.type === track(i).type || taken.synth && isSynth(i));
export function copySteps(i, steps, sound) {
  const { type } = track(i), group = groupOf(type, sound ?? 0), part = sound === null ? null : s => ({ tie: 0, notes: s.notes.filter(x => rowIn(type, x.n) === sound), k: Object.fromEntries(Object.entries(s.k || {}).filter(([name]) => name.startsWith(group) || /^(mix|fx)\./.test(name))) });
  taken = { type, sound, synth: isSynth(i), steps: P.takeSteps(patternOf(i), steps, isSynth(i), part) }; return taken.steps.length;
}
/* Returns how many of them had no room */
export function putSteps(i, to, sound) {
  if (!canPut(i)) return 0; const { type, patch } = track(i), one = taken.sound !== null, onto = sound ?? taken.sound, was = groupOf(type, taken.sound ?? 0), group = groupOf(type, onto ?? 0), len = (patternOf(i)?.steps.length || 16);
  const keep = s => ({ tie: s.tie, notes: one ? s.notes.map(x => ({ ...x, n: x.n - taken.sound + onto })) : s.notes, ...(s.k && taken.type === type && { k: one ? Object.fromEntries(Object.entries(s.k).map(([name, v]) => [name.startsWith(was) ? group + name.slice(was.length) : name, v]).filter(([name]) => name in patch || /^(mix|fx)\./.test(name))) : s.k }) });
  const list = taken.steps.map(({ d, run }) => ({ d, run: run.map(keep) }));
  editPattern(i, 'Paste steps', p => P.putSteps(p, list, to, mostOf(track(i)), one ? n => rowIn(type, n) === onto : null, name => name.startsWith(group))); return list.filter(({ d }) => to + d >= len).length;
}

// Mix
export function toggleMute(i) { const on = !track(i).muted; store.setMix(i, { muted: on }); say(titleOf(i), on ? 'Muted' : 'On'); }
export function toggleSolo(i) { store.setMix(i, { solo: !track(i).solo }); }
export const setMix = (i, values) => store.setMix(i, values);
/* How much of a track goes into an effect. Drums have an amount each: together they read as the highest,
   and are moved together, keeping their proportions even after a visit to zero. */
export const whole = key => ['level', 'glitch', 'filter', 'chorus'].includes(key); // the same for all drums of a track
const shapes = new Map(), amountsOf = (values, key) => Object.keys(values).filter(k => k.endsWith(`.${key}`));
export function amount(i, key) { const t = track(i); return t.type === 'drums' && !whole(key) ? Math.max(...amountsOf(t.patch, key).map(k => t.patch[k])) : t[key]; }
export function setAmount(i, key, v) {
  const t = track(i); if (t.type !== 'drums' || whole(key)) return store.setMix(i, { [key]: v });
  const names = amountsOf(t.patch, key), most = amount(i, key), id = `${t.id} ${key}`; if (most > .001) shapes.set(id, names.map(k => t.patch[k] / most));
  const shape = shapes.get(id) || names.map(() => 1), values = { ...t.patch }; names.forEach((k, n) => { values[k] = v * shape[n]; });
  store.change(`Drums ${key}`, [{ kind: 'patch', track: i, value: { values, name: t.patchName } }], `amount ${i} ${key}`);
}
export const amountDefault = key => Math.max(...amountsOf(pipesOf(), key).map(k => pipesOf()[k]));
const AT_ONCE = { filter: 1, chorus: .6 }; // these start turned down everywhere, so whoever asks for one of their own gets to hear it
/* An effect that a track has to itself starts as the one on Mix is, and keeps its settings while it is not used */
export const hasOwn = (i, unit) => !!track(i).own?.includes(unit);
export const fxOf = i => ({ ...store.project.effects, ...track(i).fx });
export function setOwn(i, unit, on) {
  const { own = [], fx = {} } = track(i), known = settingsOf(unit), { effects } = store.project; if (own.includes(unit) === on) return;
  const up = on && unit in AT_ONCE && amount(i, unit) < .005 && { [unit]: AT_ONCE[unit] };
  store.setMix(i, { ...up, own: on ? [...own, unit] : own.filter(u => u !== unit), fx: { ...Object.fromEntries(known.map(k => [k, effects[k]])), ...fx } });
}
export const setFx = (i, name, value) => store.setMix(i, { fx: { ...track(i).fx, [name]: value } });
/* Is this the setting of an effect that the track shares with the others at the moment? */
export const isIdle = (i, name) => name.startsWith('fx.') && !hasOwn(i, name.split('.')[1]);
export const setEffect = (name, value) => store.setEffects({ [name]: value });
/* Hold an effect on the whole mix. An amount of null lets go. */
export const perform = (name, amount, mode = 0) => send({ t: 'perform', name, amount, mode });
/* Turns one effect far up on everything for as long as it is held, so that it can be told apart. Nothing is changed in the jam. */
export function audition(name, on) {
  if (!on) { store.project.tracks.forEach((_, i) => sendMix(i)); return sendEffects(); }
  if (name === 'glue' || name === 'tape') send({ t: 'effects', values: { [name]: 1 } });
  else store.project.tracks.forEach((_, i) => send({ t: 'mix', track: i, [name]: name === 'duck' || name === 'glitch' || name === 'filter' ? 1 : .85 })); if (name === 'glitch') { send({ t: 'effects', values: { 'glitch.often': 1 } }); store.project.tracks.forEach((_, i) => { if (hasOwn(i, 'glitch')) send({ t: 'patch', track: i, values: { 'fx.glitch.often': 1 } }); }); }
}
/* Plays the jam without any effects, at the same loudness, until switched back */
export function setPlain(on) { live.plain = on; send({ t: 'plain', on }); tell('effects'); }

// Playing by hand
const inChord = new Set(); // the notes that were last started by a one-finger chord, by track
export const noteOn = (i, note, accent = 0, chord = false) => { inChord[chord ? 'add' : 'delete'](`${track(i).id} ${note}`); send({ t: 'on', track: i, note, accent }); };
/* What one finger plays on this track */
export const setChord = (i, chord) => store.setMix(i, { chord });
/* What the arp of this track does with the notes that are held */
export const arpOf = i => track(i).arp || ARP_AT_FIRST;
export const setArp = (i, values) => store.setMix(i, { arp: { ...arpOf(i), ...values } });
/* Does it play these keys? On a sampler it is for one pad. */
export const hasArp = (i, pad) => arpOf(i).on && (track(i).type !== 'sampler' || arpOf(i).pad === pad);
export const noteOff = (i, note) => send({ t: 'off', track: i, note });
/* Notes held on other gear, by track, to be shown on the keys */
export const hands = new Map(), handsMoved = () => tell('hands');
export const bend = (i, value) => send({ t: 'bend', track: i, value });

let lastChord = {};
/* A note instead of the others of its pad. It comes first and they go after, so that the step keeps its knobs. */
function inPlace(p, step, note, limit) { const others = (p?.steps[step].notes || []).map(x => x.n).filter(n => n !== note && padOf(n) === padOf(note)), q = P.addNote(p, step, note, limit + others.length); return others.length ? P.removeNote(q, step, others) : q; }
function recorded(m) {
  const lap = Math.floor(live.step / ((track(m.track).variations[m.slot]?.bars || 1) * 16)), merge = `record ${m.track} ${m.slot} ${lap}`;
  const { type } = track(m.track), limit = mostOf(track(m.track)); if (m.kind === 'length' && type === 'drums') return;
  // A one-finger chord replaces what is in the step, or on a sampler what its pad has there. Its notes arrive together, so only the first one clears it.
  const now = performance.now(), chord = m.kind === 'note' && inChord.has(`${track(m.track).id} ${m.note}`), at = `${m.track} ${m.slot} ${m.step} ${type === 'sampler' ? padOf(m.note) : ''}`, first = chord && !(lastChord.at === at && now - lastChord.time < 60);
  if (chord) lastChord = { at, time: now };
  editPattern(m.track, 'Recording', p => m.kind === 'note' ? first ? type === 'sampler' ? inPlace(p, m.step, m.note, limit) : P.setChord(p, m.step, [m.note], false) : P.addNote(p, m.step, m.note, limit) : type === 'sampler' ? P.setLength(p, m.step, m.note, m.length) : P.holdNote(p, m.step, m.note, m.length), merge, m.slot);
  if (m.kind === 'note' && m.accent > .5) editPattern(m.track, 'Recording', p => P.setHit(p, m.step, m.note, { a: 1 }), merge, m.slot); // struck hard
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
/* Any knob by its full name, for knobs on other gear. i is null for the effects of the whole box. */
export const knobValue = (i, name) => i === null ? store.project.effects[name] : /^(mix|fx)\./.test(name) ? base(i, name) : valueNow(i, name);
export const turnKnob = (i, name, v) => i === null ? setEffect(name, v) : name.startsWith('mix.') ? setMix(i, { [name.slice(4)]: v }) : name.startsWith('fx.') ? setFx(i, name.slice(3), v) : setControl(i, name, v);
/* The knobs with recorded movement in the variation that is playing, and taking it away again */
export const movedKnobs = i => Object.keys(patternOf(i)?.motion || {});
export function clearMovement(i, name = null) {
  const what = name ? fullName(CONTROLS[track(i).type][name]) : 'All knobs';
  editPattern(i, 'Remove movement', p => P.clearMotion(p, name)); say('Movement removed', what);
}
export function loadPatch(i, patch) {
  const rest = { drums: unshaped(), fold: { wav: 0 } }[track(i).type]; // a sound saved before these were there does not mention them
  store.change(`Sound ${patch.name}`, [{ kind: 'patch', track: i, value: { values: { ...track(i).patch, ...rest, ...patch.values }, name: patch.name } }, ...(patch.lfos ? [{ kind: 'lfos', track: i, value: patch.lfos }] : [])]);
  say(patch.name);
}

// Knobs for one step alone. A place is { slot, step, sound }, with sound null on a synth. With `steps` it is about several, and what is shown is that of `step`.
const stepsOf = at => at.steps || [at.step];
const mine = (i, at) => name => name.startsWith(groupOf(track(i).type, at.sound)) || /^(mix|fx)\./.test(name);
const base = (i, name) => name.startsWith('fx.') ? fxOf(i)[name.slice(3)] : name.startsWith('mix.') ? track(i)[name.slice(4)] : track(i).patch[name];
export const stepAt = (i, at) => track(i)?.variations[at.slot]?.steps[at.step];
export const hitsAt = (i, at) => (stepAt(i, at)?.notes || []).filter(x => at.sound === null || x.n % TRACKS[track(i).type].rows === at.sound);
export const locksIn = (i, step, at) => Object.keys(step?.k || {}).filter(mine(i, at));
export const locksOf = (i, at) => locksIn(i, stepAt(i, at), at);
export const stepValue = (i, at, name) => P.lockAt(track(i).variations[at.slot], at.step, name) ?? base(i, name);
export function setLock(i, at, name, value) { const all = stepsOf(at); editPattern(i, `${all.length > 1 ? `${all.length} steps` : P.stepName(at.step)} ${controlOf(track(i).type, name).label.toLowerCase()}`, p => all.reduce((q, k) => P.setLock(q, k, name, value), p), `lock ${i} ${at.slot} ${all} ${name}`, at.slot); }
/* Gives one knob of a step back to the track, or all of them */
export function clearLocks(i, at, name = null) { const which = name ? n => n === name : mine(i, at), all = stepsOf(at); if (all.some(step => Object.keys(stepAt(i, { ...at, step })?.k || {}).some(which))) editPattern(i, name ? 'Reset knob' : 'Reset step', p => all.reduce((q, k) => P.clearLocks(q, k, which), p), null, at.slot); }
/* Taking a drum or pad out of a step takes its knobs along */
export const withoutHit = (i, p, step, sound, notes) => P.removeNote(P.clearLocks(p, step, name => name.startsWith(groupOf(track(i).type, sound))), step, notes);
/* A drum or pad moves to another step with its own knobs. Mix and effect knobs of the step are shared, so they stay for the others that play there and come along as well. */
export const withHitMoved = (i, p, from, to, sound) => {
  const { type } = track(i), group = groupOf(type, sound), shared = name => !name.startsWith(group) && mine(i, { sound })(name), k = Object.entries(p.steps[from].k || {}).filter(([name]) => shared(name));
  return k.reduce((q, [name, v]) => P.setLock(q, to, name, v), P.moveHit(p, from, to, n => n % TRACKS[type].rows === sound, name => name.startsWith(group), mostOf(track(i))));
};
/* Plays one step while the music stands still */
export function tryStep(i, at) {
  const notes = hitsAt(i, at).map(x => x.n), s = stepAt(i, at); if (live.playing || !notes.length) return;
  send({ t: 'try', track: i, step: s, notes, accent: hitsAt(i, at)[0].a }); setTimeout(() => { for (const n of notes) noteOff(i, n); }, 300);
}

// LFOs: at most one on each knob. Without a depth there is none. Where i is null, they are those on the effects of the whole box.
export const lfosAt = i => i === null ? store.project.lfos || [] : track(i).lfos;
export const kindAt = i => i === null ? 'box' : track(i).type;
export const lfoOf = (i, name) => lfosAt(i).find(l => l.to === name);
/* They are numbered in the order they came */
export const lfoNumber = (i, name) => lfosAt(i).findIndex(l => l.to === name) + 1;
/* What an LFO is on: a knob, or the speed or reach of another one */
export function lfoTarget(i, name) { const up = parentOf(name); return up ? `LFO ${lfoNumber(i, up) || ''} ${name.endsWith(RATE) ? 'speed' : 'reach'}` : fullName(targetOf(kindAt(i), name)); }
/* The LFOs that move this one go when it goes. more: LFOs to put back along with it */
export const lfosOn = (i, name) => lfosAt(i).filter(l => l.to.startsWith(`${name}@`));
export function setLfo(i, name, lfo, merge = null, more = []) {
  const lfos = lfosAt(i), had = lfos.some(l => l.to === name); if (!lfo && !had) return true;
  if (lfo && !had && lfos.length + more.length >= MOST_LFOS) { say(`${MOST_LFOS} LFOs are in use`, 'Remove one first'); return false; }
  store.change(`LFO ${lfoTarget(i, name)}`, [{ kind: 'lfos', track: i, value: !lfo ? lfos.filter(l => l.to !== name && !l.to.startsWith(`${name}@`)) : had ? lfos.map(l => l.to === name ? { ...lfo, to: name } : l) : [...lfos, { ...lfo, to: name }, ...more] }], merge && `lfo ${i} ${name} ${merge}`); return true;
}

// Designed waves. They belong to the phone, so every jam can use them.
export const waves = () => store.waves;
/* Keeps a wave: in place of the one with its id, or as a new one. Returns its id, or null when there is no room. */
export function keepWave(wave) {
  const had = waveOf(wave.id); if (!had && store.waves.length >= MOST_WAVES) { say(`${MOST_WAVES} waves are saved`, 'Remove one first'); return null; }
  const w = { ...structuredClone(wave), id: had ? wave.id : newId() };
  store.change(`Wave ${w.name}`, [{ kind: 'waves', value: had ? store.waves.map(x => x.id === w.id ? w : x) : [...store.waves, w] }]); return w.id;
}
export function removeWave(id) { const { name } = waveOf(id); store.change(`Remove wave ${name}`, [{ kind: 'waves', value: store.waves.filter(w => w.id !== id) }]); say(`${name} removed`, 'Undo brings it back'); }
/* The names of the tracks that use a wave */
export function usersOf(id) { return store.project.tracks.flatMap((t, i) => { let yes = false; eachWave({ tracks: [t] }, isWave, (at, k) => { yes ||= at[k] === id; }); return yes ? [titleOf(i)] : []; }).concat((store.project.lfos || []).some(l => l.shape === id) ? ['Mix'] : []); }
/* The wave in the designer is heard beside the jam: { tables } changes it, { on, note } starts and stops it */
export const tryWave = m => send({ t: 'tryout', ...m }, m.tables ? [m.tables.buffer] : []);

// Capture: the engine hands over what it has kept, slice by slice
let capture = null;
/* bars: how many whole bars to cut, or 0 for everything kept. Resolves to { slices, rate, seconds, lines, bpm }, the lines being where bars begin, or null when there is nothing. */
export function captureMix(bars = 0) {
  if (capture) return Promise.resolve(null);
  return new Promise(done => { capture = { slices: [], done, rate: 0, length: 0 }; send({ t: 'capture', bars }); });
}
function captureBegins(m) { if (!capture) return; capture.rate = m.rate; capture.length = m.length; capture.lines = m.lines; capture.bpm = m.bpm; if (m.length < 1) { capture.done(null); capture = null; } }
function captureSlice(m) { if (!capture) return; capture.slices.push(m.slice); if (m.last) { const { slices, rate, length, lines, bpm, done } = capture; capture = null; done({ slices, rate, seconds: length / rate, lines, bpm }); } }

/* Puts another jam in place of this one. Undo brings the old one back. */
export function openProject(project, waves = []) { joinSounds([], waves, project); store.change(`Open ${project.name}`, [{ kind: 'project', value: project }]); }
/* Sounds and waves join the ones here, together with a jam that uses them. A wave that was changed on this phone since then comes in beside it. */
export function joinSounds(patches, waves, project = null) {
  const moved = new Map(), fresh = [];
  for (const w of waves) { const mine = waveOf(w.id); if (mine && sameSound(mine, w)) continue; const beside = mine && store.waves.find(x => x.name === w.name && sameSound(x, w)); if (beside) { moved.set(w.id, beside.id); continue; } if (mine) moved.set(w.id, newId()); fresh.push(mine ? { ...w, id: moved.get(w.id) } : w); }
  const follow = (at, k) => { at[k] = moved.get(at[k]) ?? at[k]; }; if (moved.size) { if (project) eachWave(project, isWave, follow); for (const p of patches) eachInPatch(p, isWave, follow); }
  if (fresh.length) store.addWaves(fresh);
  if (patches.length) store.addPatches(patches);
}

// Pads. Recorded sound is never changed; a pad only says which part of it to play, and how.
const padDefaults = pad => Object.fromEntries(Object.entries(FACTORY.sampler[0].values).filter(([k]) => k.startsWith(`pad${pad + 1}.`)));
/* places: [{ pad, sample: { id, name } or null, values, from }]. The pad takes over the LFOs of pad `from`, and otherwise has none. */
function setPads(i, label, places) {
  const t = track(i), samples = [...t.samples], patch = { ...t.patch };
  let { lfos } = t; const own = (list, pad) => list.filter(l => l.to.startsWith(`pad${pad + 1}.`));
  for (const { pad, sample, values = {}, from = -1 } of places) { lfos = [...lfos.filter(l => !own(lfos, pad).includes(l)), ...own(t.lfos, from).map(l => ({ ...l, to: l.to.replace(`pad${from + 1}.`, `pad${pad + 1}.`) }))].slice(0, MOST_LFOS); samples[pad] = sample; Object.assign(patch, padDefaults(pad)); for (const f in values) patch[`pad${pad + 1}.${f}`] = values[f]; }
  store.change(label, [{ kind: 'pads', track: i, value: { samples, patch } }, ...(lfos.length || t.lfos.length ? [{ kind: 'lfos', track: i, value: lfos }] : [])]);
}
export function putSample(i, pad, name, sample, values) {
  const id = makeId(); addSample(id, sample).then(ok => { if (!ok) say('Not saved', 'The phone is out of space'); });
  setPads(i, `${name} on pad ${pad + 1}`, [{ pad, sample: { id, name }, values }]);
}
export const clearPad = (i, pad) => setPads(i, `Clear pad ${pad + 1}`, [{ pad, sample: null }]);
/* Spreads parts of one pad's sound over that pad and the ones after it */
export function slicePad(i, pad, parts) {
  const t = track(i), { id, name } = t.samples[pad], kept = Object.fromEntries(Object.keys(PAD_FIELDS).filter(f => !['start', 'end', 'mode', 'fit', 'root'].includes(f)).map(f => [f, t.patch[`pad${pad + 1}.${f}`]]));
  setPads(i, 'Slice', parts.slice(0, t.samples.length - pad).map(([start, end], k) => ({ pad: pad + k, from: k ? -1 : pad, sample: { id, name: `${name.replace(/ \d+$/, '')} ${k + 1}` }, values: { ...kept, start, end } })));
}
/* Moves both ends of the part that plays at once */
export const movePart = (i, pad, start, end) => store.change('Part', [{ kind: 'patch', track: i, value: { values: { ...track(i).patch, [`pad${pad + 1}.start`]: start, [`pad${pad + 1}.end`]: end }, name: track(i).patchName } }], `part ${i} ${pad}`);
/* The same sound, with everything set as here, on the next empty pad */
export function copyPad(i, pad) {
  const t = track(i), n = t.samples.length, to = t.samples.map((_, k) => (pad + 1 + k) % n).find(k => !t.samples[k]); if (to === undefined) return say('All pads are in use', 'Clear one first');
  setPads(i, `Copy pad ${pad + 1}`, [{ pad: to, from: pad, sample: t.samples[pad], values: Object.fromEntries(Object.keys(PAD_FIELDS).map(f => [f, t.patch[`pad${pad + 1}.${f}`]])) }]); say('Copied', `To pad ${to + 1}`);
}
/* Which key plays a pad as it is: the note its sound has, tuning included, so that the keys are in tune with the other tracks */
const notesFound = new Map(); let settled = true, before = 0;
/* While the ends of a part are being dragged, its note is left as it was, and looked for once they are let go */
export const settle = on => { settled = on; };
export function rootOf(i, pad) {
  const { patch, samples } = track(i), v = f => patch[`pad${pad + 1}.${f}`], s = samples[pad] && sampleOf(samples[pad].id); let root = Math.round(v('root'));
  if (!root && s && !settled) root = before; else if (!root && s) {
    const a = Math.min(v('start'), v('end')), b = Math.max(v('start'), v('end')), key = `${samples[pad].id} ${a.toFixed(2)} ${b.toFixed(2)}`;
    if (!notesFound.has(key)) { if (notesFound.size > 200) notesFound.clear(); notesFound.set(key, Math.round(findNote(s, a, b) ?? 0)); }
    before = root = notesFound.get(key);
  }
  return (root || 60) + Math.round(v('tune') * 24);
}
let ear = null;
/* What the microphone hears, in short blocks, until the returned function is called */
export const listen = fn => { ear = fn; return () => { if (ear === fn) ear = null; }; };
/* Quiet for a recording: the music is only turned down, and runs on underneath */
export const hush = on => send({ t: 'hush', on });

/* A piece of sound on its own, { rate, channels, data }: round and round, or once after a moment of silence. The jam runs on unheard until it is over. */
let heardOut = () => {};
export function listenTo(sample, { loop = false, wait = 0, done = () => {} } = {}) { heardOut = done; send({ t: 'listen', sample, loop, wait }, [sample.data.buffer]); }
export const stopListening = () => { heardOut = () => {}; send({ t: 'listen' }); };

export function undo() { const label = store.undo(); say(label ? 'Undid' : 'Nothing to undo', label || ''); }
export function redo() { const label = store.redo(); say(label ? 'Did again' : 'Nothing to redo', label || ''); }
export function newJam(example = false) {
  const fresh = newProject(example), old = store.project;
  if (example) { fresh.tracks.pop(); for (const s of fresh.scenes) if (s) { s.pick.pop(); s.mutes.pop(); } } // the example has no sounds for the sampler
  store.change(example ? 'Example jam' : 'New jam', [{ kind: 'project', value: { ...fresh, bpm: old.bpm, swing: old.swing, age: old.age, when: old.when, key: old.key, scale: old.scale, lock: old.lock, effects: { ...old.effects }, lfos: structuredClone(old.lfos || []) } }]);
}
