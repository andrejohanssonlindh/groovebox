import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { HELD, LOOP, Sampler } from '../audio/instruments/sampler.js';
import * as P from '../js/patterns.js';
import { equalSlices, findSound, hitSlices, makeId, makeSample } from '../js/sampling.js';

const SR = 48000, B = 16, sine = (hz, s, rate = SR) => Float32Array.from({ length: s * rate }, (_, i) => .9 * Math.sin(2 * Math.PI * hz * i / rate));
const mono = (x, rate = SR) => makeSample([x], rate);
function setup(sample, values = {}) { const s = new Sampler(SR); s.assign([sample]); for (const k in values) s.set(`pad1.${k}`, values[k]); return s; }
function run(s, seconds) { const n = Math.ceil(seconds * SR / B) * B, L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i += B) s.render(L.subarray(i, i + B), B, R.subarray(i, i + B)); return [L, R]; }
const rises = x => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n; };
const loudest = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), jump = x => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
const play = (s, seconds) => { s.noteOn(0); return run(s, seconds); };

test('a sound plays at its own pitch, whatever rate it was recorded at', () => { for (const rate of [44100, 48000, 16000]) assert.ok(Math.abs(rises(play(setup(mono(sine(500, 1, rate), rate)), .9)[0]) - 450) <= 1, `${rate}`); });
test('tune moves in semitones, and an octave up is twice the pitch', () => { assert.ok(Math.abs(rises(play(setup(mono(sine(500, 1)), { tune: .5 }), .4)[0]) - 400) <= 1); assert.ok(Math.abs(rises(play(setup(mono(sine(500, 1)), { tune: -.5 }), .8)[0]) - 200) <= 1); });
test('start and end choose the part, and backwards turns it round', () => {
  const ramp = mono(Float32Array.from({ length: SR }, (_, i) => i / SR)), at = (x, s) => x[Math.round(s * SR)]; let [x] = play(setup(ramp, { start: .25, end: .5 }), .5); const k = at(x, .2) / .45;
  assert.ok(Math.abs(at(x, .05) / k - .3) < .005); assert.ok(Math.abs(at(x, .3)) < 1e-6); [x] = play(setup(ramp, { start: .25, end: .5, back: 1 }), .5); assert.ok(Math.abs(at(x, .05) / k - .45) < .005); assert.ok(Math.abs(at(x, .2) / k - .3) < .005);
});
test('once plays to the end, held stops with the finger, a loop goes on', () => {
  const tone = mono(sine(200, .3)); for (const [mode, early, late] of [[0, true, false], [HELD, false, false], [LOOP, false, false]]) { const s = setup(tone, { mode }); play(s, .1); s.noteOff(0); assert.equal(loudest(run(s, .1)[0].subarray(4000)) > .1, early, `after lifting, ${mode}`); assert.equal(loudest(run(s, .3)[0].subarray(9000)) > .01, late); }
  const s = setup(tone, { mode: LOOP }); play(s, 2); assert.ok(loudest(run(s, .1)[0]) > .5); s.set('pad1.back', 1); assert.ok(loudest(run(s, 1)[0].subarray(40000)) > .5);
});
test('nothing clicks: cut parts, struck again, let go', () => {
  const tone = mono(sine(100, 1)), smooth = jump(play(setup(tone), .5)[0]) * 1.02, s = setup(tone, { start: .1025, end: .5025, mode: HELD }), all = [];
  s.noteOn(0); all.push(...run(s, .07)[0]); s.noteOn(0); all.push(...run(s, .05)[0]); s.noteOff(0); all.push(...run(s, .2)[0]); s.noteOn(0); all.push(...run(s, .6)[0]); assert.ok(jump(all) < smooth * 4, `${jump(all)} against ${smooth}`); assert.ok(jump(all) < .06);
});
test('stereo stays stereo, all the way through the box', () => {
  const both = makeSample([sine(300, .5), new Float32Array(SR / 2)], SR); let [l, r] = play(setup(both), .3); assert.ok(loudest(l) > .5 && loudest(r) < 1e-6);
  const e = new Engine(SR); e.message({ t: 'plain', on: true }); e.message({ t: 'sample', id: 'a', sample: both }); e.message({ t: 'pads', track: 4, ids: ['a'] }); e.message({ t: 'set', track: 4, name: 'pad1.level', value: .8 }); run({ render: (a, n, b) => {} }, .01);
  l = new Float32Array(128); r = new Float32Array(128); e.message({ t: 'on', track: 4, note: 0 }); let a = 0, b = 0; for (let i = 0; i < 60; i++) { e.render(l, r, 128); a = Math.max(a, loudest(l)); b = Math.max(b, loudest(r)); } assert.ok(a > .1, `${a}`); assert.ok(b < a * .3, `${b} against ${a}`);
  e.message({ t: 'hush', on: true }); for (let i = 0; i < 40; i++) e.render(l, r, 128); assert.ok(loudest(l) < .002, 'hushed'); e.message({ t: 'pads', track: 4, ids: [null] }); assert.equal(e.samples.size, 0);
});
test('a written length holds the note over later steps', () => {
  const e = new Engine(SR), l = new Float32Array(128), r = new Float32Array(128), step = SR * 60 / 120 / 4, at = s => { let m = 0; while (e.seq.step + e.seq.pos < s) { e.render(l, r, 128); m = loudest(l); } return m; }; e.message({ t: 'clock', bpm: 120, swing: 0 });
  e.message({ t: 'sample', id: 'a', sample: mono(sine(300, 3)) }); e.message({ t: 'pads', track: 4, ids: ['a', 'a'] }); for (const n of [1, 2]) for (const [k, v] of [['mode', HELD], ['level', .8]]) e.message({ t: 'set', track: 4, name: `pad${n}.${k}`, value: v });
  e.message({ t: 'pattern', track: 4, slot: 0, pattern: P.setLength(P.addNote(P.addNote(null, 0, 0), 2, 1), 0, 0, 6) }); e.message({ t: 'play', on: true }); assert.ok(step > 0); assert.ok(at(1.5) > .1); assert.ok(at(5.5) > .1, 'still held after another pad has played'); assert.ok(at(7.8) < .03, 'let go');
});
test('extremes stay finite and quiet afterwards', () => { for (const v of [0, 1]) for (const tune of [-1, 1]) for (const mode of [0, 1, 2]) { const s = setup(mono(sine(400, .2)), { start: v, end: v, tone: v, decay: v, tune, mode, back: v }); s.noteOn(0, 1); assert.ok(run(s, .2)[0].every(Number.isFinite)); s.allNotesOff(); run(s, .3); assert.ok(loudest(run(s, .1)[0]) < 1e-3); } });

test('trimming finds the sound and refuses silence', () => { const x = new Float32Array(SR * 2); x.set(sine(200, .5), SR); for (let i = 0; i < x.length; i++) x[i] += .002 * Math.sin(i * 77); const [a, b] = findSound(x, SR); assert.ok(a < SR && a > SR * .99); assert.ok(b > SR * 1.5 && b < SR * 1.57); assert.equal(findSound(new Float32Array(SR), SR), null); });
test('quiet recordings are made loud', () => assert.ok(loudest(mono(sine(100, .1).map(v => v * .05)).data) > 28000));
test('slicing: equal parts, and by hits', () => {
  assert.deepEqual(equalSlices(.2, .6, 2).map(p => p.map(v => +v.toFixed(6))), [[.2, .4], [.4, .6]]); const x = new Float32Array(SR), hits = [0, .22, .5, .81]; hits.forEach((h, k) => { for (let i = 0; i < 5000; i++) x[h * SR + i] += [1, .5, .8, .6][k] * Math.sin(i * .2) * Math.exp(-i / 1200); });
  const parts = hitSlices(mono(x), 0, 1, 12); assert.equal(parts.length, 4); parts.forEach(([a], k) => assert.ok(Math.abs(a - hits[k]) < .012, `${a}`)); assert.equal(parts[3][1], 1); assert.equal(hitSlices(mono(x), 0, 1, 2).length, 2); assert.match(makeId(), /^[a-z0-9]{8,40}$/);
});
