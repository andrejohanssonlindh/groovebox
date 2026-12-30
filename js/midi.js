/* Other gear. Notes, knobs and the clock come in here and are passed to box.js; what the engine sends goes out here at its exact time.
   Which gear there is and what it does belongs to the phone. Where a track is sent belongs to the jam: track.midi = { channel, way, here, to }. */
import { accentOf } from '../audio/midi-out.js';
import { SIDE } from '../audio/side.js';
import { audio } from './audio.js';
import * as box from './box.js';
import * as aside from './side.js';
import { controlOf, EFFECTS, fullName, noteName, TRACKS } from './controls.js';

const KEPT = 'hard.midi', OTHER_CLOCK = 1000, LET_GO = 400; // ms: until another device may lead, and until a knob that is no longer turned is let go
export const midi = { state: 'off', inputs: [], outputs: [], heard: '', sync: 'own', keys: 'screen', knobs: [] }; // state: off, asking, on, denied or missing. knobs: { cc, channel, type, name }, type being an instrument or 'box'
let access = null, here = 0, onScreen = null, watcher = () => {}, learning = null;
export const onMidi = fn => { watcher = fn; };
/* The track that was opened last, and what its page makes of a note: take(note, all that are held) returns the note to play */
export function playOn(i, take = null) { here = i; onScreen = take; }

const keep = () => { const { state, sync, keys, knobs } = midi; try { localStorage.setItem(KEPT, JSON.stringify({ on: state === 'on', sync, keys, knobs })); } catch { /* it lasts until the app is closed */ } };
export function setMidi(values) { Object.assign(midi, values); keep(); apply(); }
const ports = new Map(); // a number for each device, by name
const numberOf = name => { if (!ports.has(name)) ports.set(name, ports.size + 1); return ports.get(name); };
function apply() {
  const on = midi.state === 'on', names = midi.outputs.map(o => o.name);
  box.setGear(!on || (midi.sync === 'lead' && !names.length) ? 'own' : midi.sync, m => !on || !m?.channel || !names.length || (m.to && !names.includes(m.to)) ? null : { ...m, port: m.to ? numberOf(m.to) : 0 }); aside.sideGear(on, names, numberOf); watcher();
}

/* Asks for access. The browser shows its question once and remembers the answer. */
export async function startMidi() {
  if (!navigator.requestMIDIAccess) { midi.state = 'missing'; return watcher(); }
  midi.state = 'asking'; watcher();
  try { access = await navigator.requestMIDIAccess(); } catch { midi.state = 'denied'; return watcher(); }
  midi.state = 'on'; access.onstatechange = connect; connect(); keep();
}
export function stopMidi() {
  letAllGo(); if (access) { access.onstatechange = null; for (const p of access.inputs.values()) p.onmidimessage = null; }
  midi.state = 'off'; apply(); access = null; midi.inputs = midi.outputs = []; keep(); watcher();
}
const nameOf = p => p.name || p.manufacturer || 'MIDI device';
function connect() {
  const list = map => [...map.values()].filter(p => p.state !== 'disconnected').map(port => ({ name: nameOf(port), port }));
  const were = midi.inputs; midi.inputs = list(access.inputs); midi.outputs = list(access.outputs);
  for (const { name, port } of midi.inputs) port.onmidimessage = e => take(name, e.data, e.timeStamp || performance.now());
  for (const { name } of were) if (!midi.inputs.some(x => x.name === name)) letAllGo(name); // pulled out while keys were down
  apply();
}

// In
const down = new Map(), pedals = new Set(), waiting = new Map(), turning = new Map(), places = new Map(); // keys that sound, by device, channel and note; pedals held; keys let go under one; knobs being turned; where each knob was
let leader = null, song = null;
const trackAt = id => box.project().tracks.findIndex(t => t.id === id);
const target = channel => { const n = box.project().tracks.length, i = midi.keys === 'channel' ? channel : here; return i < n ? i : -1; };
/* A note for a track whose page is not on screen */
const DRUM = { 35: 0, 36: 0, 37: 1, 38: 1, 39: 2, 40: 1, 41: 5, 42: 3, 43: 5, 44: 3, 45: 5, 46: 4, 47: 6, 48: 6, 50: 6 };
export function padFrom(type, note, way) {
  if (type === 'sampler' || way === 'row') return ((note - 36) % 12 + 12) % 12 % TRACKS[type].rows;
  while (note > 59) note -= 24; while (note < 35) note += 24; return DRUM[note] ?? 7;
}

function release(key) {
  const x = down.get(key); if (!x) return; down.delete(key); waiting.delete(key); lifted.set(key, performance.now()); if (x.side) return aside.lift(x.note); const i = trackAt(x.id); if (i < 0) return;
  if (![...down.values()].some(y => y.id === x.id && y.note === x.note)) { box.hands.get(x.id)?.delete(x.note); box.noteOff(i, x.note); } box.handsMoved();
}
function letAllGo(name = null) { for (const [key, x] of [...down]) if (name === null || x.from === name) release(key); if (name === null) pedals.clear(); else for (const p of [...pedals]) if (p.startsWith(`${name} `)) pedals.delete(p); }

function press(from, channel, number, velocity) {
  if (onScreen === 'side' && midi.keys === 'screen') { // the page for other gear is open: its chords and arp are for these keys too, unless they are what it sent itself
    const key = `${from} ${channel} ${number}`; if (aside.isOurs(from, channel)) return; release(key); down.set(key, { side: true, note: number, from }); return aside.press(number, velocity);
  }
  const i = target(channel), key = `${from} ${channel} ${number}`; if (i < 0) return; release(key); const t = box.track(i), { type } = t;
  const held = [...down.values()].filter(x => x.id === t.id).map(x => x.note), note = i === here && typeof onScreen === 'function' ? onScreen(number, held) : TRACKS[type].rows ? padFrom(type, number, t.midi?.way) : number;
  down.set(key, { id: t.id, note, from }); if (!box.hands.has(t.id)) box.hands.set(t.id, new Set()); box.hands.get(t.id).add(note);
  box.noteOn(i, note, accentOf(velocity)); box.handsMoved();
}

/* A few knobs work without being tied: the ones that nearly all gear agrees on */
const USUAL = { 7: () => 'mix.level', 10: () => 'mix.pan', 91: () => 'mix.reverb', 71: t => ({ glod: 'emp', poly: 'res', fold: 'fold', veck: 'fold' })[t], 72: t => ({ poly: 'rel', fold: 'rel', veck: 'rel' })[t], 73: t => ({ glod: 'atk', poly: 'atk', fold: 'atk', veck: 'atk' })[t], 74: t => ({ glod: 'cut', poly: 'cut', fold: 'tone', veck: 'tone' })[t], 75: t => ({ glod: 'dec', poly: 'dec', fold: 'dec', veck: 'dec' })[t] };
/* The knob moves on from where the one on screen is, and both reach the end together, so nothing jumps */
export const onward = (value, was, now) => now > was ? value + (now - was) * (1 - value) / (1 - was) : now < was ? value - (was - now) * value / was : value;
function turn(from, channel, cc, raw) {
  if (learning) { const done = learning; learning = null; done({ cc, channel }); return; }
  const tied = midi.knobs.find(k => k.cc === cc && k.channel === channel), T = box.project().tracks; let i = target(channel), name = tied?.name;
  if (tied?.type === 'box') i = null; else if (tied) { if (T[i]?.type !== tied.type) i = T.findIndex(t => t.type === tied.type); } else name = i >= 0 ? USUAL[cc]?.(T[i].type) : null;
  if (!name || i === -1) return; const c = i === null ? EFFECTS[name] : controlOf(T[i].type, name); if (!c || (i !== null && box.isIdle(i, name))) return;
  const place = `${from} ${channel} ${cc}`, now = raw / 127, was = places.get(place); places.set(place, now); const wide = c.high - c.low, at = (box.knobValue(i, name) - c.low) / wide; let v = now;
  if (c.kind === 'knob') { if (was === undefined && Math.abs(now - at) > .02) return box.say(fullName(c), c.read(c.low + at * wide)); v = was === undefined ? now : onward(at, was, now); }
  v = c.low + Math.max(0, Math.min(1, v)) * wide; if (c.kind !== 'knob') v = Math.round(v);
  const key = i === null ? `box ${name}` : `${T[i].id} ${name}`, plain = i !== null && !/^(mix|fx)\./.test(name), held = turning.get(key);
  if (plain) { if (held) clearTimeout(held); else box.grab(i, name); const { id } = T[i]; turning.set(key, setTimeout(() => { turning.delete(key); const k = trackAt(id); if (k >= 0) box.letGo(k, name); }, LET_GO)); }
  box.turnKnob(i, name, v); box.say(fullName(c), c.read(v));
}

function clock(from, status, at) {
  if (midi.sync !== 'follow') return; const now = performance.now(); if (leader && leader.name !== from && now - leader.seen < OTHER_CLOCK) return; leader = { name: from, seen: now }; // one at a time
  if (status === 0xF8) box.tick(audio.fromPage(at));
  else if (status === 0xFC) { box.other('stop'); box.play(false); song = null; }
  else { box.other(status === 0xFA ? 'start' : 'continue', status === 0xFB ? song : 0); song = null; }
}
function take(from, data, at) {
  const [status, a = 0, b = 0] = data; if (!audio.running) return;
  if (status >= 0xF8) { if ([0xF8, 0xFA, 0xFB, 0xFC].includes(status)) clock(from, status, at); return; }
  if (status === 0xF2) { song = a + b * 128; return; } if (status >= 0xF0) return;
  const kind = status & 0xF0, channel = status & 15, pedal = `${from} ${channel}`, key = `${pedal} ${a}`;
  if (kind === 0x90 && b) { press(from, channel, a, b); note(`${noteName(a)}, note ${a}, channel ${channel + 1}`); }
  else if (kind === 0x80 || kind === 0x90) { if (pedals.has(pedal)) waiting.set(key, pedal); else release(key); }
  else if (kind === 0xE0) { const i = target(channel); if (i >= 0) box.bend(i, Math.max(-1, Math.min(1, (a + b * 128 - 8192) / 8191))); }
  else if (kind === 0xB0) {
    if (a === 64) { if (b >= 64) pedals.add(pedal); else { pedals.delete(pedal); for (const [k, p] of [...waiting]) if (p === pedal) release(k); } }
    else if (a >= 120) { for (const k of [...down.keys()]) if (k.startsWith(`${pedal} `)) release(k); } else { turn(from, channel, a, b); note(`knob ${a}, channel ${channel + 1}`); }
  }
}
const note = what => { midi.heard = what; watcher('heard'); };

// Ties between knobs. A knob on the gear moves one thing, and each thing is moved by one knob.
export const canTie = (type, name) => !name.includes('@') && !/(^|\.)pitch$/.test(name) && !!(type === 'box' ? EFFECTS[name] : controlOf(type, name));
export const tieOf = (type, name) => midi.knobs.find(k => k.type === type && k.name === name);
export const untie = (type, name) => setMidi({ knobs: midi.knobs.filter(k => k.type !== type || k.name !== name) });
/* Takes the next knob that is turned on the gear. Returns a function that stops waiting. */
export function tie(type, name) {
  const mine = learning = at => setMidi({ knobs: [...midi.knobs.filter(k => (k.type !== type || k.name !== name) && (k.cc !== at.cc || k.channel !== at.channel)), { ...at, type, name }] });
  return () => { if (learning === mine) learning = null; };
}
export const isTying = () => !!learning;

// Out
const last = new Map(), used = new Set(); // no message may overtake an earlier one
function send(m) {
  if (!midi.outputs.length) return; const now = performance.now();
  for (let k = 0; k < m.at.length; k++) {
    if (m.hand[k] === SIDE && (m.bytes[k * 3] & 0xF0) === 0x90) aside.wentOut(m.bytes[k * 3 + 1]);
    const status = m.bytes[k * 3], clocked = status >= 0xF8, at = audio.toPage(m.at[k]), bytes = clocked ? [status] : [status, m.bytes[k * 3 + 1], m.bytes[k * 3 + 2]];
    for (const { name, port } of midi.outputs) {
      if (m.ports[k] && m.ports[k] !== ports.get(name)) continue;
      if (m.hand[k] === 1 && fromItself(name, status, bytes[1])) continue;
      const when = Math.max(at, last.get(name) || 0); last.set(name, when); if (!clocked) used.add(status & 15);
      try { if (when > now + 1) port.send(bytes, when); else port.send(bytes); } catch { /* it was pulled out this moment */ }
    }
  }
}
/* A synth whose own keys play a track does not get those notes back, or it would play them twice */
const lifted = new Map(); // when keys were let go, as the engine answers a moment later
const fromItself = (name, status, number) => { const key = `${name} ${status & 15} ${number}`; return down.has(key) || performance.now() - (lifted.get(key) ?? -Infinity) < 500; };
box.onGear(m => { if (m.t === 'midi') send(m); else watcher(); });
addEventListener('pagehide', () => { for (const { port } of midi.outputs) try { for (const c of used) port.send([0xB0 | c, 123, 0]); if (midi.sync === 'lead') port.send([0xFC]); } catch { /* gone already */ } });

/* As it was left: with access given before, it is there again without a question */
export async function resumeMidi() {
  let was = null; try { was = JSON.parse(localStorage.getItem(KEPT)); } catch { /* starts afresh */ } if (!was) return;
  if (['own', 'lead', 'follow'].includes(was.sync)) midi.sync = was.sync; if (['screen', 'channel'].includes(was.keys)) midi.keys = was.keys; if (Array.isArray(was.knobs)) midi.knobs = was.knobs.filter(k => typeof k?.name === 'string' && Number.isInteger(k.cc) && (k.type === 'box' || Object.hasOwn(TRACKS, k.type)) && canTie(k.type, k.name));
  if (!was.on) return; const asked = await navigator.permissions?.query({ name: 'midi' }).catch(() => null); if (!asked || asked.state === 'granted') await startMidi();
}
