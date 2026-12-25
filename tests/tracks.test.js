import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B);
const beat = n => [0, 4, 8, 12].reduce((p, s) => P.addNote(p, s, n), null);
const run = (e, seconds, each = () => {}) => { for (let i = 0; i < seconds * SR / B; i++) { e.render(L, R, B); each(L); } };
const drums = { id: 'a', type: 'drums' }, bass = { id: 'b', type: 'glod' }, lead = { id: 'c', type: 'fold' };

test('an engine without tracks runs, and takes messages meant for the whole box', () => {
  const e = new Engine(SR, B, []); e.message({ t: 'clock', bpm: 90, when: 'end' }); e.message({ t: 'play', on: true }); e.message({ t: 'on', track: 0, note: 1 }); run(e, 1);
  assert.equal(e.seq.bpm, 90); assert.ok(e.seq.step > 4);
});
test('adding and removing tracks leaves the clock, the other tracks and their sound alone', () => {
  const make = () => { const e = new Engine(SR, B, []); e.message({ t: 'tracks', rev: 1, list: [drums, bass] }); e.message({ t: 'pattern', track: 0, slot: 0, pattern: beat(0) }); e.message({ t: 'pattern', track: 1, slot: 0, pattern: beat(40) }); e.message({ t: 'play', on: true }); run(e, .6); return e; };
  const plain = make(), e = make(), kept = e.tracks[1].instrument;
  e.message({ t: 'tracks', rev: 2, list: [drums, bass, lead] });
  for (let i = 0; i < 300; i++) { plain.render(L, R, B); const was = L.slice(); e.render(L, R, B); assert.deepEqual(L, was); }
  assert.equal(e.seq.step, plain.seq.step);
  const steps = []; e.onevent = m => { if (m.t === 'step') steps.push([m.rev, m.step, m.slots.length]); };
  e.message({ t: 'tracks', rev: 3, list: [bass, lead] }); assert.equal(e.tracks[0].instrument, kept); assert.ok(e.seq.tracks[0].pattern, 'its notes came along'); run(e, .5);
  assert.ok(steps.every(s => s[0] === 3 && s[2] === 2)); for (let i = 2; i < steps.length; i++) assert.equal(steps[i][1], steps[i - 1][1] + 1);
  assert.equal(e.leaving.length, 0, 'the removed track has faded out and is gone');
});
test('a track removed in the middle of a note fades instead of clicking', () => {
  const e = new Engine(SR, B, []); e.message({ t: 'plain', on: true }); e.message({ t: 'tracks', rev: 1, list: [bass] }); e.message({ t: 'set', track: 0, name: 'cut', value: .3 }); e.message({ t: 'on', track: 0, note: 33 }); run(e, .5);
  let last = L[B - 1], held = 0, after = 0; const jump = into => l => { for (const x of l) { into(Math.abs(x - last)); last = x; } };
  run(e, .3, jump(d => { held = Math.max(held, d); })); e.message({ t: 'tracks', rev: 2, list: [] }); run(e, .3, jump(d => { after = Math.max(after, d); }));
  assert.ok(after <= held * 1.2, `${after} against ${held}`); run(e, .5); assert.ok(Math.max(...L.map(Math.abs)) < 1e-3);
});
test('two samplers can share a sound, and it goes when neither uses it', () => {
  const e = new Engine(SR, B, []); e.message({ t: 'tracks', rev: 1, list: [{ id: 'x', type: 'sampler' }, { id: 'y', type: 'sampler' }] });
  e.message({ t: 'sample', id: 's', sample: { rate: 48000, channels: 1, data: new Int16Array(100) } }); e.message({ t: 'pads', track: 0, ids: ['s'] }); e.message({ t: 'pads', track: 1, ids: ['s'] });
  e.message({ t: 'pads', track: 0, ids: [null] }); assert.ok(e.samples.has('s')); e.message({ t: 'tracks', rev: 2, list: [{ id: 'x', type: 'sampler' }] }); assert.ok(!e.samples.has('s'));
});
test('the length of a note can be changed, and cut again', () => {
  let p = P.addNote(P.addNote(null, 2, 50), 4, 60); p = P.setSpan(p, 2, 4); assert.equal(P.spanAt(p, 2), 4); assert.equal(p.steps[4].notes[0].n, 50);
  p = P.setSpan(p, 2, 1); assert.equal(P.spanAt(p, 2), 1); assert.equal(p.steps[3].notes.length, 0); assert.equal(P.setSpan(p, 14, 9).steps.length, 16);
});
