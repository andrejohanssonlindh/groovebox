/* Which notes a variation really plays, and when, so that they can be read and keyed into something else. Chords and the arp are taken apart
   into single notes by running the same sequencer and arp as the engine, only without sound and as fast as it goes. */
import { Arp, STEPS } from '../audio/arp.js';
import { padOf, pitchOf } from '../audio/instruments/sampler.js';
import { CHUNK, Sequencer } from '../audio/sequencer.js';
import { voicesOf } from './controls.js';
import { hit } from './patterns.js';

const FINE = 48, BPM = 120, RATE = FINE * CHUNK * BPM / 15; // chunks in a step: both halves and thirds of a step fall on one
const MOST_BARS = 16; // longer than this nobody reads
export const GRIDS = [1, 2, 1.5]; // boxes for each step, tried in this order: as here, twice as fine, and three for every two

/* Plays it and writes down { at, n, long, c, a, r }, times in steps. c: chance, a: accent, r: repeats */
function listen(track, pattern, steps) {
  const sampler = track.type === 'sampler', arp = track.type === 'drums' ? null : new Arp(track.type), chances = new Map(), open = new Map(), out = []; let chunks = 0;
  const parts = n => sampler ? `${padOf(n)} ${(pitchOf(n) + 120) % 12}` : n % 12, chanceOf = n => arp?.takes(n) ? chances.get(parts(n)) ?? 1 : chances.get(n) ?? 1;
  const end = n => { const x = open.get(n); if (x) { x.long = chunks / FINE - x.at; open.delete(n); } };
  const engine = {
    sr: RATE, position: 0, now: () => engine.seq.step < 0 ? 0 : engine.seq.step + engine.seq.pos,
    strike(i, n, a) { end(n); const x = { at: Math.max(0, chunks - 1) / FINE, n, long: 0, c: chanceOf(n), a: a > 0 ? 1 : 0, r: 1, arp: !!arp?.takes(n) }; if (!x.arp) x.r = repeats.get(n) || 1; open.set(n, x); out.push(x); }, lift(i, n) { end(n); }
  }, repeats = new Map();
  // Every note is played here, whatever its chance, and is struck once in its step; how often it comes and how many times is written beside it
  const plain = { bars: pattern.bars, motion: {}, steps: pattern.steps.map(s => ({ tie: s.tie, ...(s.k && { k: s.k }), notes: s.notes.map(x => ({ ...hit(x.n, x.a), l: x.l, was: x })) })) };
  const gate = track.patch.gate ?? .55, seq = engine.seq = new Sequencer(RATE, 1, {
    lock(i, s, n) { t.gate = s.k?.gate ?? gate; const x = s.notes.find(y => y.n === n)?.was; if (x) { chances.set(n, x.c); chances.set(parts(n), x.c); repeats.set(n, x.r); } },
    noteOn(i, n, a) { arp?.press(n, a, STEPS); if (!arp?.takes(n)) engine.strike(i, n, a); }, noteOff(i, n) { arp?.release(engine, i, n, STEPS); if (!arp?.takes(n)) engine.lift(i, n); }, step() {}, click() {}, recorded() {}, scene() {}, bar() {}
  });
  seq.bpm = BPM; const t = seq.tracks[0]; t.overlap = sampler; t.gate = gate; t.patterns[0] = plain;
  if (arp && track.arp?.on) arp.set(engine, 0, track.arp); seq.play();
  while (chunks < steps * FINE) { chunks++; seq.advance(CHUNK); arp?.run(engine, 0, 1 / FINE); }
  for (const x of open.values()) x.long = chunks / FINE - x.at;
  return out;
}

/* A sound with fewer voices than notes struck together keeps the last ones, as the instrument does */
function heard(track, notes) {
  if (track.type === 'drums' || track.type === 'sampler') return notes; const voices = voicesOf({ type: track.type, patch: track.patch });
  return notes.filter((x, k) => !(notes[k + voices] && notes[k + voices].at - x.at < 1e-6));
}

/* How many times round until it starts over: [first round that belongs to it, rounds], or null */
function cycle(laps, most) {
  for (let n = 1; n <= most; n++) for (const from of [0, 1]) { let same = true; for (let k = from; same && k + n < laps.length; k++) same = laps[k] === laps[k + n]; if (same) return [from, n]; }
  return null;
}

/* All that is needed to draw it: { bars, rounds, ends, random, parts }, or null when nothing plays.
   bars: how many are shown. rounds: how often the variation goes round in them. ends: false when it goes on differently after that.
   parts: one for the synths, one for each drum or pad: { sound, grid, late, together, loop, used, bars: [{ like, cells: [{ on: [notes], held }] }] }
   together: the most notes struck at once. loop: after how many boxes the whole line starts over, when that is not a number of bars, or 0.
   like: the bar before it that is the same, or -1. held: a note from before still sounds. late: some notes lie between the boxes, each says how far in `off` */
export function chart(track, pattern) {
  if (!pattern?.steps.some(s => s.notes.length)) return null;
  const len = pattern.steps.length, most = Math.max(1, Math.floor(MOST_BARS / pattern.bars)), rounds = most * 2 + 2, all = heard(track, listen(track, pattern, len * (rounds + 1))), random = !!track.arp?.on && track.arp.way === 'random' && all.some(x => x.arp);
  const laps = Array.from({ length: rounds }, () => []); for (const x of all) { const k = Math.floor(x.at / len + 1e-6); if (k < rounds) laps[k].push(`${Math.round((x.at - k * len) * FINE)} ${x.n} ${Math.round(x.long * 8)} ${x.c} ${x.a} ${x.r}`); }
  const found = cycle(laps.map(l => l.sort().join()), most), [from, n] = found || [0, random ? 1 : most], span = n * len, bars = n * pattern.bars;
  const shown = all.filter(x => x.at > from * len - 1e-6 && x.at < (from + n) * len - 1e-6).map(x => ({ ...x, at: x.at - from * len })), rows = track.type === 'drums' || track.type === 'sampler';
  const sounds = rows ? [...new Set(shown.map(x => padOf(x.n)))].sort((a, b) => a - b) : [null];
  const parts = sounds.map(sound => {
    const mine = shown.filter(x => sound === null || padOf(x.n) === sound), off = (x, g) => { const at = x.at * g; return at - Math.floor(at + .05); }, grid = GRIDS.find(g => mine.every(x => Math.abs(off(x, g)) < .05)) || 1, per = 16 * grid;
    const cells = Array.from({ length: bars * per }, () => ({ on: [], held: false }));
    for (const x of mine) {
      const at = Math.floor(x.at * grid + .05), between = off(x, grid), long = track.type === 'drums' ? 1 : Math.max(1, Math.min(span * grid, x.arp ? Math.round(x.long * grid) : Math.ceil(x.long * grid - .05)));
      cells[at].on.push({ n: x.n, long, c: x.c, a: x.a, r: x.r, off: between < .05 ? 0 : between }); for (let k = 1; k < long; k++) if (found || at + k < cells.length) cells[(at + k) % cells.length].held = true;
    }
    for (const c of cells) c.on.sort((a, b) => a.off - b.off || (track.type === 'sampler' ? pitchOf(a.n) - pitchOf(b.n) : a.n - b.n));
    const keys = cells.map(c => JSON.stringify(c)); let loop = 0; if (found && bars > 1) for (let p = 1; p < cells.length && !loop; p++) if (cells.length % p === 0 && keys.every((k, i) => k === keys[(i + p) % keys.length])) loop = p;
    const said = [], out = Array.from({ length: bars }, (_, b) => { const own = cells.slice(b * per, b * per + per), key = JSON.stringify(own), like = said.indexOf(key); said.push(key); return { cells: own, like }; });
    return { sound, grid, loop: loop % per ? loop : 0, late: mine.some(x => Math.abs(off(x, grid)) >= .05), together: Math.max(...cells.map(c => c.on.filter(x => x.off === c.on[0].off).length)), used: [...new Set(mine.map(x => x.n))].sort((a, b) => track.type === 'sampler' ? pitchOf(a) - pitchOf(b) : a - b), bars: out };
  });
  return { bars, rounds: n, ends: !!found, random, parts };
}
