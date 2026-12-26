import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { accentOf, velocityOf } from '../audio/midi-out.js';
import { noteFor } from '../audio/instruments/sampler.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B);
/* An engine whose outgoing messages are collected, with their times. Every block can first be told something. */
function rig(types = ['drums', 'glod', 'sampler']) {
  const e = new Engine(SR, B, types), out = [], events = []; e.onevent = m => events.push({ ...m });
  const take = () => { for (let k = 0; k < e.midi.count; k++) out.push({ at: e.midi.at[k], b: [...e.midi.bytes.subarray(k * 3, k * 3 + 3)], port: e.midi.port[k], hand: e.midi.hand[k] }); e.midi.count = 0; };
  const run = (seconds, each = () => {}) => { const end = e.time + seconds; while (e.time < end) { each(e.time); e.render(L, R, B); take(); } };
  return { e, out, events, run, send: m => e.message(m), notes: () => out.filter(m => m.b[0] < 0xA0) };
}
const line = (n, at) => at.reduce((p, s) => P.addNote(p, s, n), P.blank());
const route = (track, more) => ({ t: 'route', track, channel: 1, way: 'standard', here: true, port: 0, ...more });
let seed = 7; const shake = ms => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - .5) * 2 * ms / 1000; };
/* Another box: ticks at a tempo, heard some milliseconds late and a little unevenly */
function gear(r, { bpm, from = r.e.time, late = .02, jitter = 1.5, start = true }) {
  let k = 0, next = from; const g = { bpm, on: true, ticks: 0, each(now) { while (g.on && next + late <= now) { if (start && k === 0) r.send({ t: 'other', does: 'start', step: 0 }); r.send({ t: 'tick', at: next + shake(jitter) }); k++; next += 2.5 / g.bpm; } g.place = () => (k + (r.e.time - next) * g.bpm / 2.5) / 6; } }; return g;
}

test('velocity and accent are the same thing both ways', () => { for (const v of [1, 40, 96, 127]) assert.equal(velocityOf(accentOf(v)), v); assert.equal(velocityOf(0), 96); assert.equal(velocityOf(1), 127); });
test('notes go out on time, and each one ends', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 120, swing: 0 }); r.send(route(1, { channel: 3, port: 2 })); r.send({ t: 'pattern', track: 1, slot: 0, pattern: line(48, [0, 4, 8, 12]) }); r.send({ t: 'play', on: true }); r.run(4); r.send({ t: 'play', on: false }); r.run(.01);
  const ons = r.notes().filter(m => m.b[0] === 0x92), offs = r.notes().filter(m => m.b[0] === 0x82); assert.equal(ons.length, 8); assert.equal(offs.length, 8);
  ons.forEach((m, k) => { assert.ok(Math.abs(m.at - k * .5) < .001, `${m.at}`); assert.deepEqual([m.b[1], m.b[2], m.port], [48, 96, 2]); });
});
test('drums go out as usual notes, as a row of pads, or a channel each', () => {
  const said = way => { const r = rig(); r.send(route(0, { way })); for (const note of [0, 1, 7]) r.send({ t: 'on', track: 0, note }); r.run(.01); return r.notes().map(m => [m.b[0] - 143, m.b[1]]); };
  assert.deepEqual(said('standard'), [[1, 36], [1, 38], [1, 51]]); assert.deepEqual(said('row'), [[1, 36], [1, 37], [1, 43]]); assert.deepEqual(said('each'), [[1, 60], [2, 60], [8, 60]]);
  const r = rig(); r.send(route(2, { way: 'each' })); r.send({ t: 'on', track: 2, note: noteFor(3, 5) }); r.run(.01); assert.deepEqual(r.notes()[0].b.slice(0, 2), [0x93, 65]);
});
test('no note is left hanging when a track is muted, sent elsewhere or removed', () => {
  for (const end of [{ t: 'mute', track: 1, on: true }, route(1, { channel: 5 }), { t: 'tracks', rev: 1, list: [{ id: '0', type: 'drums' }] }, { t: 'panic' }]) {
    const r = rig(); r.send(route(1)); let p = line(50, [0]); p = P.setSpan(p, 0, 12); r.send({ t: 'pattern', track: 1, slot: 0, pattern: p }); r.send({ t: 'play', on: true }); r.run(.5); assert.equal(r.notes().length, 1); r.send(end); r.run(.01); assert.deepEqual(r.notes()[1].b, [0x80, 50, 0], end.t);
  }
});
test('a track can play other gear without being heard here', () => {
  const level = here => { const r = rig(); r.send(route(1, { here })); r.send({ t: 'on', track: 1, note: 48 }); r.run(.3); return Math.max(...L.map(Math.abs)); }; assert.ok(level(true) > .02); assert.ok(level(false) < .003);
});
test('leading: start, then 24 even ticks to a beat whatever the swing, then stop', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 100, swing: .8, sync: 'lead' }); r.run(1); const idle = r.out.length; assert.ok(Math.abs(idle - 40) <= 1, 'the tempo is known before the start'); r.out.length = 0;
  r.send({ t: 'play', on: true }); r.run(6); r.send({ t: 'play', on: false }); r.run(.01);
  assert.equal(r.out[0].b[0], 0xFA); const at = r.out.findIndex(m => m.b[0] === 0xFC), ticks = r.out.slice(1, at); assert.ok(at > 0); assert.ok(ticks.every(m => m.b[0] === 0xF8)); assert.ok(Math.abs(ticks.length - 241) <= 1, `${ticks.length}`); assert.ok(ticks[0].at > r.out[0].at);
  ticks.forEach((m, k) => assert.ok(Math.abs(m.at - ticks[0].at - k * .025) < .0008, `tick ${k} at ${m.at}`));
});
test('told to lead while it plays, it starts the others at the next bar', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 120, swing: 0 }); r.send({ t: 'play', on: true }); r.run(.7); r.send({ t: 'clock', sync: 'lead' }); r.run(2); const starts = r.out.filter(m => m.b[0] === 0xFA); assert.equal(starts.length, 1); assert.ok(Math.abs(starts[0].at - 2) < .004, `${starts[0].at}`);
});
for (const [bpm, swing] of [[120, 0], [87.5, .6], [172, 0], [60, 0]]) test(`following ${bpm} bpm: the same tempo and the same place`, () => {
  const r = rig(); r.send({ t: 'clock', bpm: 104, swing, sync: 'follow' }); r.run(.3); const g = gear(r, { bpm }); r.run(6, g.each); assert.ok(r.e.seq.playing);
  let worst = 0; r.run(10, now => { g.each(now); worst = Math.max(worst, Math.abs(r.e.seq.straight() - g.place())); }); assert.ok(worst * 15000 / bpm < 5, `${(worst * 15000 / bpm).toFixed(1)} ms apart`); assert.ok(Math.abs(r.e.seq.bpm - bpm) < bpm * .012, `${r.e.seq.bpm}`);
  const told = r.events.filter(m => m.t === 'tempo').at(-1).bpm; assert.ok(Math.abs(told - bpm) < bpm * .012);
});
test('following a tempo that changes', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 120, swing: 0, sync: 'follow' }); const g = gear(r, { bpm: 120 }); r.run(4, g.each); g.bpm = 132; r.run(5, g.each); assert.ok(Math.abs(r.e.seq.bpm - 132) < 1.5, `${r.e.seq.bpm}`); assert.ok(Math.abs(r.e.seq.straight() - g.place()) < .06); g.bpm = 70; r.run(6, g.each); assert.ok(Math.abs(r.e.seq.straight() - g.place()) < .06, `${r.e.seq.straight() - g.place()}`);
});
test('when the clock goes silent the music plays on at the same tempo', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 90, swing: 0, sync: 'follow' }); const g = gear(r, { bpm: 140 }); r.run(5, g.each); const step = r.e.seq.step; r.run(4); assert.ok(r.e.seq.playing); assert.ok(Math.abs(r.e.seq.step - step - 4 * 140 / 15) < 2); assert.equal(r.events.filter(m => m.t === 'tempo').at(-1).bpm, 0);
});
test('stop, go on, and start again', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 120, swing: 0, sync: 'follow' }); const g = gear(r, { bpm: 120 }); r.run(2.52, g.each); r.send({ t: 'other', does: 'stop' }); r.send({ t: 'play', on: false }); r.run(1, g.each); assert.ok(!r.e.seq.playing, 'ticks alone do not start it');
  r.send({ t: 'other', does: 'continue', step: null }); r.run(.1, g.each); assert.ok(Math.abs(r.e.seq.step - 20) <= 1, `${r.e.seq.step}`); r.send({ t: 'other', does: 'continue', step: 32 }); r.run(.1, g.each); assert.equal(r.e.seq.step, 32);
  r.send({ t: 'other', does: 'start', step: 0 }); r.run(.1, g.each); assert.equal(r.e.seq.step, 0); assert.ok(r.e.seq.playing);
});
test('play pressed here joins gear that is running already', () => {
  const r = rig(); r.send({ t: 'clock', bpm: 120, swing: 0, sync: 'follow' }); const g = gear(r, { bpm: 120 }); r.run(1, g.each); r.send({ t: 'play', on: false }); r.run(1.3, g.each); r.send({ t: 'play', on: true }); r.run(3, g.each); assert.ok(Math.abs(r.e.seq.straight() - g.place()) < .05);
});
test('a hard hit is recorded as an accent', () => { const r = rig(); r.send({ t: 'clock', bpm: 120, recording: true }); r.send({ t: 'play', on: true }); r.run(.2); r.send({ t: 'on', track: 0, note: 1, accent: 1 }); assert.equal(r.events.filter(m => m.t === 'recorded').at(-1).accent, 1); });
