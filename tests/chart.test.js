import test from 'node:test';
import assert from 'node:assert/strict';
import { ARP_SPEEDS, ARPS } from '../audio/arp.js';
import { Engine } from '../audio/engine.js';
import { noteFor } from '../audio/instruments/sampler.js';
import { chart } from '../js/chart.js';
import { makeTrack } from '../js/patches.js';
import * as P from '../js/patterns.js';

const AM = [57, 60, 64], held = (bars, at, long, notes = AM) => P.setSpan(P.setChord(P.blank(bars), at, notes), at, long);
const track = (type, arp) => ({ ...makeTrack(type, 0), ...(arp && { arp: { on: true, way: 'up', speed: 2, octaves: 1, pad: 0, ...arp } }) });
const read = c => c.parts[0].bars.map(b => b.cells.map(x => x.on.map(y => y.n).join('+') || (x.held ? '-' : '.')).join(' '));

/* What the instrument is told by the real engine, in steps */
function played(t, pattern, steps) {
  const SR = 48000, B = 128, STEP = SR * 15 / 120, e = new Engine(SR, B, [t.type]), L = new Float32Array(B), R = new Float32Array(B), log = []; let frame = 0;
  e.tracks[0].instrument = { noteOn: n => log.push({ at: (frame + e.offset) / STEP, n }), noteOff() {}, set() {}, allNotesOff() {}, render(o) { o.fill(0); } };
  e.message({ t: 'clock', bpm: 120, swing: 0 }); if (t.arp) e.message({ t: 'arp', track: 0, ...t.arp }); e.message({ t: 'pattern', track: 0, slot: 0, pattern }); e.message({ t: 'play', on: true });
  e.seq.tracks[0].gate = t.patch.gate ?? .55; for (; frame < steps * STEP; frame += B) e.render(L, R, B); return log.filter(x => x.at < steps - .05);
}
const written = c => c.parts.flatMap(q => q.bars.flatMap((b, n) => b.cells.flatMap((s, k) => s.on.map(x => ({ at: n * 16 + (k + x.off) / q.grid, n: x.n }))))).sort((a, b) => a.at - b.at || a.n - b.n);

test('it shows what the engine plays: every way and speed, chords that change, start late or go on over the end', () => {
  const two = P.setSpan(P.setChord(held(2, 0, 12), 16, [53, 57, 60]), 16, 14);
  for (const pattern of [held(1, 0, 16), held(1, 3, 6), two]) for (const way of ARPS.filter(w => w !== 'random')) ARP_SPEEDS.forEach((_, speed) => {
    const t = track('poly', { way, speed, octaves: 2 }), c = chart(t, pattern), got = written(c), want = played(t, pattern, c.bars * 16).sort((a, b) => Math.round((a.at - b.at) * 20) || a.n - b.n);
    assert.deepEqual(got.map(x => x.n), want.map(x => x.n), `${way} ${speed}`); got.forEach((x, k) => assert.ok(Math.abs(x.at - want[k].at) < .06, `${way} ${speed}: ${x.at} for ${want[k].at}`));
  });
});
test('a chord without the arp stands in its box, and is held', () => { const c = chart(track('poly'), held(1, 4, 4)); assert.deepEqual(read(c), ['. . . . 57+60+64 - - - . . . . . . . .']); assert.equal(c.parts[0].together, 3); assert.equal(c.parts[0].bars[0].cells[4].on[0].long, 4); });
test('a note goes on over the end', () => assert.deepEqual(read(chart(track('poly'), held(1, 13, 6))), ['- - - . . . . . . . . . . 57+60+64 - -']));
test('an arp that does not fit the variation is shown until it starts over, with the shortcut', () => {
  const c = chart(track('poly', { octaves: 2 }), held(1, 0, 16)); assert.equal(c.bars, 3); assert.equal(c.rounds, 3); assert.ok(c.ends); assert.equal(c.parts[0].loop, 6); assert.deepEqual(c.parts[0].used, [57, 60, 64, 69, 72, 76]);
  const three = chart(track('poly', { speed: 5 }), held(1, 0, 16)); assert.equal(three.bars, 9); assert.equal(three.parts[0].loop, 9);
});
test('one that takes too long, or never repeats, says so', () => { const c = chart(track('poly', { way: 'both', octaves: 4 }), held(16, 0, 256)); assert.equal(c.ends, false); assert.equal(c.bars, 16); const r = chart(track('poly', { way: 'random' }), held(1, 0, 16)); assert.ok(r.random); assert.equal(r.ends, false); assert.equal(r.bars, 1); });
test('between the steps: finer boxes where they fit, else how late', () => {
  for (const [speed, grid, boxes] of [[0, 2, 32], [1, 1.5, 24], [3, 1.5, 24]]) { const q = chart(track('poly', { speed }), held(1, 0, 16)).parts[0]; assert.equal(q.grid, grid); assert.equal(q.bars[0].cells.length, boxes); assert.ok(!q.late); }
  const q = chart(track('poly', { speed: 1 }), held(1, 1, 3)).parts[0]; assert.equal(q.grid, 1); assert.ok(q.late); assert.ok(Math.abs(q.bars[0].cells[1].on[1].off - 1 / 3) < .03);
});
test('a sound with one voice plays one note of a chord', () => { assert.deepEqual(chart(track('fold'), held(1, 0, 2)).parts[0].used, [64]); });
test('chance, accent and repeats are written beside the note, also through the arp', () => {
  const p = P.setHit(held(1, 0, 1), 0, null, { c: .25, r: 3, a: 1 }), x = chart(track('poly'), p).parts[0].bars[0].cells[0].on; assert.equal(x.length, 3); assert.ok(x.every(y => y.c === .25 && y.r === 3 && y.a === 1));
  assert.ok(chart(track('poly', {}), p).parts[0].bars[0].cells[0].on.every(y => y.c === .25));
});
test('drums and pads have a part each, and the arp on one pad leaves the others alone', () => {
  const p = [0, 4, 8, 12].reduce((q, s) => P.addNote(P.addNote(q, s, 0), s + 2, 3), P.blank(2)), c = chart(track('drums'), p); assert.deepEqual(c.parts.map(q => q.sound), [0, 3]); assert.equal(c.parts[1].bars[1].like, -1);
  const s = P.addNote([0, 4, 7].reduce((q, n) => P.addNote(q, 0, noteFor(0, n)), P.blank()), 0, noteFor(2, 0)); const d = chart(track('sampler', {}), s.steps[0].notes.reduce((q, x) => P.setLength(q, 0, x.n, 8), s)); assert.deepEqual(d.parts.map(q => q.bars[0].cells.filter(b => b.on.length).length), [8, 1]);
});
test('bars that are the same say so, and nothing makes no chart', () => { const p = P.setBars(held(1, 0, 4), 4); assert.deepEqual(chart(track('poly'), p).parts[0].bars.map(b => b.like), [-1, 0, 0, 0]); assert.equal(chart(track('poly'), P.blank()), null); assert.equal(chart(track('poly'), null), null); });
