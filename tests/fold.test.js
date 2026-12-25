import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, Fold } from '../audio/instruments/fold.js';
import { FACTORY } from '../js/patches.js';

const SR = 48000, B = 16, loudest = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function run(s, seconds) { const n = Math.ceil(seconds * SR / B) * B, o = new Float32Array(n); for (let i = 0; i < n; i += B) s.render(o.subarray(i, i + B), B); return o; }
const make = (values = {}) => { const s = new Fold(SR); for (const k in values) s.set(k, values[k]); run(s, .1); return s; };
const power = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / x.length), p = 2 * Math.PI * hz * i / SR; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } return Math.hypot(a, b) / x.length * 4; };
const plain = { age: 0, bend2: 0, mix: 0, fold: 0, lean: 0, cont: 0, body: 0, tone: 1, sus: 1, tune2: 0 };

test('without folding it is a nearly pure tone, and folding adds harmonics', () => {
  let s = make(plain); s.noteOn(69); let x = run(s, 1).subarray(SR / 4); const one = power(x, 440); assert.ok(one > .3); assert.ok(power(x, 1320) < one * .07);
  s = make({ ...plain, fold: .7 }); s.noteOn(69); x = run(s, 1).subarray(SR / 4); assert.ok([3, 5, 7].some(h => power(x, 440 * h) > .1)); s = make({ ...plain, fold: .5, lean: .5 }); s.noteOn(69); x = run(s, 1).subarray(SR / 4); assert.ok(power(x, 880) > .02, 'leaning adds even ones'); assert.ok(Math.abs(x.reduce((a, b) => a + b) / x.length) < .02);
});
test('one voice: the last key wins and the one before comes back', () => { const s = make(plain), at = hz => power(run(s, .5).subarray(SR / 8), hz); s.noteOn(57); s.noteOn(69); assert.ok(at(440) > .3); s.noteOff(69); assert.ok(at(220) > .3); s.noteOff(57); run(s, 12); assert.equal(loudest(run(s, .1)), 0); });
test('every sound is heard, similar in level, and dies away', () => { for (const { name, values } of FACTORY.fold) { const s = make(values); s.noteOn(60); const peak = loudest(run(s, 1)); assert.ok(peak > .2 && peak < 1, `${name} ${peak}`); s.noteOff(60); run(s, 12); assert.ok(loudest(run(s, .1)) < 1e-4, name); } });
test('bright high notes alias little', () => { const s = make({ ...plain, fold: 1, shape: 0 }), f = 440 * 2 ** (27 / 12); s.noteOn(96); const x = run(s, 1).subarray(SR / 3), all = Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length); let lines = 0; for (let h = 1; h * f < SR / 2; h++) lines += power(x, h * f) ** 2 / 2; assert.ok(Math.abs(Math.sqrt(lines) / all - 1) < .02, `${Math.sqrt(lines)} of ${all}`); });
test('every extreme stays finite and in range', () => { let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 80; k++) { const v = {}; for (const n in DEFAULTS) v[n] = n === 'ratio' ? Math.floor(rnd() * 8) : rnd() < .4 ? 0 : rnd() < .6 ? 1 : rnd(); const s = make(v); s.noteOn(k % 2 ? 100 : 28, 1); const x = run(s, .25); assert.ok(x.every(Number.isFinite) && loudest(x) <= 1); } });
test('struck again and let go without clicks', () => { const s = make({ ...plain, dec: 1 }), all = []; for (let k = 0; k < 10; k++) { s.noteOn(57); all.push(...run(s, .033)); if (k % 2) s.noteOff(57); all.push(...run(s, .041)); } let j = 0; for (let i = 1; i < all.length; i++) j = Math.max(j, Math.abs(all[i] - all[i - 1])); assert.ok(j < .06, `${j}`); });
