/* The keys that only play other gear: what is held, and how it goes out. It belongs to the phone and not to the jam, and a held chord
   sounds on while other pages are open. */
import { accentOf } from '../audio/midi-out.js';
import * as box from './box.js';
import { noteName } from './controls.js';
import { ARP_NAMES, ARP_TIMES, chordName, chordOn, CHORDS } from './harmony.js';

const KEPT = 'hard.side', number = (v, low, high, other) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other;
/* to: the device, '' for all, or null until one was chosen */
export const side = { channel: 1, to: null, spread: false, chord: 'single', arp: { on: false, way: 'up', speed: 2, octaves: 2 }, gate: .5, hard: 96, octave: 3, latch: false };
try {
  const was = JSON.parse(localStorage.getItem(KEPT)) || {}, a = was.arp || {}, whole = (v, low, high, other) => Math.round(number(v, low, high, other));
  Object.assign(side, { channel: whole(was.channel, 1, 16, 1), to: typeof was.to === 'string' ? was.to : null, spread: !!was.spread, chord: Object.hasOwn(CHORDS, String(was.chord)) ? was.chord : 'single', gate: number(was.gate, .05, 1, .5), hard: whole(was.hard, 1, 127, 96), octave: whole(was.octave, 1, 6, 3),
    arp: { on: !!a.on, way: Object.hasOwn(ARP_NAMES, String(a.way)) ? a.way : 'up', speed: whole(a.speed, 0, ARP_TIMES.length - 1, 2), octaves: whole(a.octaves, 1, 4, 2) } });
} catch { /* it starts afresh */ }

let names = [], portOf = () => 0, on = false, watcher = () => {};
export const onSide = fn => { watcher = fn; };
/* Where it goes: the device that was chosen or, before that, a Syntakt if there is one. '' is all of them. */
export const deviceNow = () => side.to ?? names.find(n => /syntakt/i.test(n)) ?? '';
export const isReady = () => on && names.length > 0 && (!deviceNow() || names.includes(deviceNow()));
/* midi.js says what gear there is */
export function sideGear(active, list, numberOf) { on = active; names = list; portOf = numberOf; tellEngine(); watcher(); }
function tellEngine() { const { channel, spread, gate, arp } = side, to = deviceNow(); box.setSide({ channel: isReady() ? channel : 0, port: to ? portOf(to) : 0, spread, gate, arp }); }
export function setSide(values) { Object.assign(side, values); const { latch, ...kept } = side; try { localStorage.setItem(KEPT, JSON.stringify(kept)); } catch { /* it lasts until the app is closed */ } tellEngine(); watcher(); }
/* Whether notes that arrive from a device on a channel could be the ones sent there, coming back */
export const isOurs = (name, channel) => (!deviceNow() || deviceNow() === name) && channel + 1 >= side.channel && channel + 1 <= side.channel + (side.spread ? 3 : 0);

// Keys. Each one starts a note or a chord, and a note sounds until the last key that wants it is let go.
const chords = new Map(), count = new Map(), down = new Set(), latched = new Set();
export const notesOf = n => { const { key, scale } = box.project(); return chordOn(n, side.chord, key, scale); };
export const sounding = () => new Set(count.keys());
function start(n, hard) {
  if (chords.has(n)) return; const notes = notesOf(n); chords.set(n, notes);
  for (const x of notes) { const c = count.get(x) || 0; count.set(x, c + 1); if (!c) box.sideNote(x, accentOf(hard)); }
  if (notes.length > 1) box.say(chordName(notes) || 'Chord', notes.map(noteName).join(' '));
}
function stop(n) { for (const x of chords.get(n) || []) { const c = count.get(x) - 1; if (c) count.set(x, c); else { count.delete(x); box.sideNote(x, null); } } chords.delete(n); }
export function press(n, hard = side.hard) {
  if (side.latch && !down.size) { const again = latched.has(n); for (const m of latched) if (m !== n || again) stop(m); latched.clear(); if (again) return watcher(); }
  down.add(n); start(n, hard); watcher();
}
export function lift(n) { if (!down.delete(n)) return; if (side.latch) latched.add(n); else stop(n); watcher(); }
/* The page is left: fingers are gone, and what Hold keeps goes on */
export function liftAll() { for (const n of [...down]) lift(n); }
export function setLatch(v) { side.latch = v; if (!v) { for (const n of latched) stop(n); latched.clear(); } watcher(); }
// Stop silences everything, here too
let was = false;
box.watch(what => { if (what !== 'step' || box.live.playing === was) return; was = box.live.playing; if (!was) { for (const n of [...chords.keys()]) stop(n); down.clear(); latched.clear(); watcher(); } });

/* The notes that went out last, for reading along */
export const lately = [];
export function wentOut(note) { lately.push(note); if (lately.length > 8) lately.shift(); watcher('out'); }
