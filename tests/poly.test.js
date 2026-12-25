import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { DEFAULTS, Poly } from '../audio/instruments/poly.js';
import { CHORDS, chordName, chordOn, inScale, SCALES } from '../js/harmony.js';
import { FACTORY } from '../js/patches.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 16, loudest = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function run(s, seconds) { const n = Math.ceil(seconds * SR / B) * B, L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i += B) s.render(L.subarray(i, i + B), B, R.subarray(i, i + B)); return [L, R]; }
const make = (values = {}) => { const s = new Poly(SR); for (const k in values) s.set(k, values[k]); run(s, .1); return s; };
const power = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / x.length), p = 2 * Math.PI * hz * i / SR; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } return Math.hypot(a, b) / x.length * 4; };
const hz = n => 440 * 2 ** ((n - 69) / 12), clean = { age: 0, chorus: 0, w1: 2, w2: 2, tune2: 0, mix: 0, cut: .9, cont: 0, sus: 1, atk: 0, spread: 0, pwm: 0 };

test('four notes sound at once, in tune, and a fifth takes over the oldest', () => {
  const s = make(clean), chord = [57, 60, 64, 67]; chord.forEach(n => s.noteOn(n)); let [x] = run(s, 1); x = x.subarray(SR / 5); for (const n of chord) assert.ok(power(x, hz(n)) > .03, `${n}: ${power(x, hz(n))}`); assert.ok(power(x, hz(62)) < .003);
  s.noteOn(72); [x] = run(s, 1); x = x.subarray(SR / 5); assert.ok(power(x, hz(72)) > .03); assert.ok(power(x, hz(57)) < .003);
});
test('chords fade away after letting go, whatever the sound', () => { for (const { name, values } of FACTORY.poly) { const s = make(values); [57, 60, 64, 67].forEach(n => s.noteOn(n)); const on = run(s, 1.5), peak = Math.max(loudest(on[0]), loudest(on[1])); assert.ok(peak > .08 && peak < 1.2, `${name} ${peak}`); [57, 60, 64, 67].forEach(n => s.noteOff(n)); run(s, 14); assert.ok(loudest(run(s, .1)[0]) < 1e-4, name); assert.ok(s.voices.every(v => v.idle), name); } });
test('strum spreads a chord, and a short chord still sounds whole', () => {
  const s = make({ ...clean, strum: 1 }); [57, 64, 69].forEach(n => s.noteOn(n)); let [x] = run(s, .1); assert.ok(power(x.subarray(1000), hz(57)) > .02 && power(x.subarray(1000), hz(64)) < .004); [57, 64, 69].forEach(n => s.noteOff(n)); [x] = run(s, .3); assert.ok(power(x.subarray(.02 * SR, .12 * SR), hz(64)) > .01); assert.ok(power(x.subarray(.14 * SR, .26 * SR), hz(69)) > .01); run(s, 5); assert.ok(s.voices.every(v => v.idle));
});
test('stealing voices and changing the chorus does not click', () => { const s = make({ ...clean, cut: .5 }), all = []; for (let k = 0; k < 24; k++) { s.noteOn(45 + (k * 5) % 24); if (k % 3 === 0) s.set('chorus', k / 3 % 4); all.push(...run(s, .05)[0]); } let j = 0; for (let i = 1; i < all.length; i++) j = Math.max(j, Math.abs(all[i] - all[i - 1])); assert.ok(j < .09, `${j}`); });
test('high notes alias little', () => { const s = make({ ...clean, w1: 0, cut: 1 }), f = hz(96); s.noteOn(96); const x = run(s, 1)[0].subarray(SR / 3), main = power(x, f); assert.ok(main > .05); for (const h of [11, 12, 13, 14]) { const folded = Math.abs(SR - h * f); assert.ok(power(x, folded) < main * .02, `${h}: ${power(x, folded) / main}`); } });
test('every extreme stays finite and in range', () => { let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 60; k++) { const v = {}; for (const n in DEFAULTS) v[n] = { w1: 2, w2: 2, oct2: 2, chorus: 3 }[n] ? Math.floor(rnd() * 3) : rnd() < .4 ? 0 : rnd() < .6 ? 1 : rnd(); const s = make(v); [30, 60, 90, 108].forEach(n => s.noteOn(n, 1)); const [l, r] = run(s, .25); assert.ok(l.every(Number.isFinite) && loudest(l) < 3.5 && loudest(r) < 3.5, `${loudest(l)} ${JSON.stringify(v)}`); } });
test('a tied chord holds and the next one releases it', () => {
  const e = new Engine(SR), l = new Float32Array(128), r = new Float32Array(128), p = P.blank(); p.steps[0].notes = [57, 60, 64].map(n => P.hit(n)); p.steps[1] = { tie: 1, notes: [57, 60, 64].map(n => P.hit(n)) }; p.steps[4].notes = [55, 59, 62].map(n => P.hit(n));
  e.message({ t: 'pattern', track: 3, slot: 0, pattern: p }); e.message({ t: 'play', on: true }); const held = () => e.tracks[3].instrument.voices.filter(v => v.held).map(v => v.note).sort(), until = s => { while (e.seq.step + e.seq.pos < s) e.render(l, r, 128); }; until(1.2); assert.deepEqual(held(), [57, 60, 64]); until(3); assert.deepEqual(held(), []); until(4.2); assert.deepEqual(held(), [55, 59, 62]);
});

test('one finger plays the chords of the key', () => {
  assert.deepEqual(chordOn(57, 'triad', 9, 'minor'), [57, 60, 64]); assert.deepEqual(chordOn(55, 'triad', 9, 'minor'), [55, 59, 62]); assert.deepEqual(chordOn(53, 'seventh', 9, 'minor'), [53, 57, 60, 64]); assert.deepEqual(chordOn(57, 'ninth', 9, 'minor'), [57, 60, 67, 71]); assert.deepEqual(chordOn(57, 'open', 9, 'minor'), [57, 64, 72]); assert.deepEqual(chordOn(60, 'single', 9, 'minor'), [60]); assert.deepEqual(chordOn(57, 'triad', 9, 'minor5'), [57, 60, 64]);
  for (const scale in SCALES) for (const kind in CHORDS) for (let key = 0; key < 12; key++) for (let n = 24; n < 109; n++) { const c = chordOn(n, kind, key, scale); assert.ok(c.length <= 4 && new Set(c).size === c.length && c.every(x => x > 0 && x <= 120)); if (n < 90 && inScale(n, key, scale)) assert.ok(c.every(x => inScale(x, key, scale) || SCALES[scale].chords)); }
});
test('chords are named', () => { for (const [notes, name] of [[[57, 60, 64], 'Am'], [[60, 64, 67], 'C'], [[59, 62, 65], 'B°'], [[53, 57, 60, 64], 'Fmaj7'], [[57, 60, 64, 67], 'Am7'], [[64, 67, 72], 'C'], [[57, 60, 67, 71], 'Am9'], [[60, 61, 62], null], [[60], null]]) assert.equal(chordName(notes), name); });
test('stirring keeps chords whole', () => { let p = P.blank(2); p.steps[0].notes = [57, 60, 64].map(n => P.hit(n)); p.steps[8].notes = [55, 59, 62].map(n => P.hit(n)); for (let k = 0; k < 20; k++) p = P.stir(p, false); assert.ok(p.steps.every(s => [0, 3].includes(s.notes.length))); });
test('a new chord takes its ties along', () => { let p = P.setChord(null, 2, [57, 60, 64]); for (const n of [57, 60, 64]) p = P.holdNote(p, 2, n, 3); p = P.setChord(p, 2, [53, 57, 60]); assert.deepEqual([2, 3, 4, 5].map(k => [p.steps[k].tie, p.steps[k].notes.length, p.steps[k].notes[0]?.n]), [[0, 3, 53], [1, 3, 53], [1, 3, 53], [0, 0, undefined]]); p = P.setChord(p, 2, []); assert.ok(P.isEmpty(p)); });
