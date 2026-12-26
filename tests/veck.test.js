import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, Veck } from '../audio/instruments/veck.js';
import { CONTROLS } from '../js/controls.js';
import { FACTORY } from '../js/patches.js';

const SR = 48000, B = 16, loudest = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function run(s, seconds) { const n = Math.ceil(seconds * SR / B) * B, L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i += B) s.render(L.subarray(i, i + B), B, R.subarray(i, i + B)); return [L, R]; }
const make = (values = {}, waves) => { const s = new Veck(SR); s.waves = waves; for (const k in values) s.set(k, values[k]); run(s, .1); return s; };
const power = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / x.length), p = 2 * Math.PI * hz * i / SR; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } return Math.hypot(a, b) / x.length * 4; };
const hz = n => 440 * 2 ** ((n - 69) / 12), clean = { age: 0, pair: 0, beat: 0, fold: 0, crease: 0, cont: 0, lfold: 0, apart: 0, atk: 0, sus: 1, tone: 1 };
const held = (values, note = 57, seconds = 1, waves) => { const s = make({ ...clean, ...values }, waves); s.noteOn(note); const [l, r] = run(s, seconds + .3); return [l.subarray(.3 * SR), r.subarray(.3 * SR)]; };

test('unfolded it is nearly pure; folding, sharper creases and folding again each add more on top', () => {
  const above = x => [3, 5, 7, 9, 11, 13, 15, 17, 19].map(h => power(x, 220 * h)), sum = v => Math.hypot(...above(held(v)[0]));
  const [x] = held({}); assert.ok(power(x, 220) > .1); assert.ok(sum({}) < power(x, 220) * .06); assert.ok(sum({ fold: .5 }) > .05);
  const high = v => Math.hypot(...above(held(v)[0]).slice(4)); assert.ok(high({ fold: .3, crease: 1 }) > 2 * high({ fold: .3 })); assert.ok(high({ fold: .3, again: .6 }) > 2 * high({ fold: .3 }));
});
test('leaning adds even harmonics, and the two sides lean opposite ways', () => {
  assert.ok(power(held({ fold: .4 })[0], 440) < .003); assert.ok(power(held({ fold: .4, lean: .5 })[0], 440) > .02);
  const [l, r] = held({ fold: .4, apart: 1, one: 1 }), both = l.map((v, i) => (v + r[i]) / 2); assert.ok(power(l, 440) > .01 && power(r, 440) > .01); assert.ok(power(both, 440) < power(l, 440) * .1, 'the even ones cancel in mono'); assert.ok(power(both, 220) > power(l, 220) * .5);
});
test('two waves beat at the same pace on every key', () => {
  for (const note of [45, 69]) { // at beat .55 the loudness comes round twice in a second
    const s = make({ ...clean, pair: 1, beat: .55 }); s.noteOn(note); const [x] = run(s, 6), loud = []; for (let i = SR; i < x.length; i += 480) loud.push(rms(x.subarray(i, i + 480 * 3)));
    const mean = loud.reduce((a, b) => a + b) / loud.length; let turns = 0; for (let i = 1; i < loud.length; i++) if (loud[i - 1] < mean && loud[i] >= mean) turns++; assert.ok(turns >= 9 && turns <= 11, `${note}: ${turns} in 5 s`);
  }
});
test('four notes at once and in tune; set to one voice, the last key wins and the one before comes back', () => {
  let s = make(clean); const chord = [57, 60, 64, 67]; chord.forEach(n => s.noteOn(n)); let x = run(s, 1)[0].subarray(SR / 5); for (const n of chord) assert.ok(power(x, hz(n)) > .05, `${n}`);
  s.noteOn(72); x = run(s, 1)[0].subarray(SR / 5); assert.ok(power(x, hz(72)) > .05 && power(x, hz(57)) < .003);
  s = make({ ...clean, one: 1 }); const at = n => power(run(s, .6)[0].subarray(SR / 5), hz(n)); s.noteOn(57); s.noteOn(69); assert.ok(at(69) > .1); assert.ok(at(57) < .01); s.noteOff(69); assert.ok(at(57) > .1); s.noteOff(57); run(s, 12); assert.equal(loudest(run(s, .1)[0]), 0);
});
test('going from four voices to one leaves nothing hanging', () => { const s = make(clean); [57, 60, 64].forEach(n => s.noteOn(n)); s.set('one', 1); s.noteOn(67); [57, 60, 64, 67].forEach(n => s.noteOff(n)); run(s, 12); assert.ok(s.voices.every(v => v.idle)); });
test('every sound is heard, similar in level, and dies away', () => {
  for (const { name, values } of FACTORY.veck) { for (const k in values) assert.ok(CONTROLS.veck[k], k); const s = make(values), notes = values.one ? [45] : [57, 64, 69]; notes.forEach(n => s.noteOn(n)); const [l, r] = run(s, 2), peak = Math.max(loudest(l), loudest(r)); assert.ok(peak > .15 && peak < 1, `${name} ${peak}`); notes.forEach(n => s.noteOff(n)); run(s, 14); assert.equal(loudest(run(s, .1)[0]), 0, name); }
});
/* How much of a sound lies away from the harmonics of `f`, from 0 to 1 */
function stray(x, f) {
  const n = 32768, re = Float64Array.from({ length: n }, (_, i) => x[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / n))), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
  for (let size = 2; size <= n; size *= 2) for (let k = 0; k < size / 2; k++) { const c = Math.cos(2 * Math.PI * k / size), s = -Math.sin(2 * Math.PI * k / size); for (let i = k; i < n; i += size) { const j = i + size / 2, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; } }
  let all = 0, off = 0; for (let i = 20; i < n / 2; i++) { const p = re[i] ** 2 + im[i] ** 2, at = i * SR / n, h = Math.max(1, Math.round(at / f)); all += p; if (Math.abs(at - h * f) > 12) off += p; } return Math.sqrt(off / all);
}
test('bright high notes alias little, sharp creases and a slope included', () => {
  for (const v of [{ fold: 1 }, { fold: .6, crease: 1, wav: 1 }, { fold: .3, wav: 2 }, { fold: .4, again: .6 }]) { const part = stray(held(v, 88)[0], hz(88)); assert.ok(part < .04, `${JSON.stringify(v)}: ${part}`); }
});
test('a designed wave is played, and one that is gone gives the sine', () => {
  const table = Float32Array.from({ length: 2049 }, (_, i) => Math.sin(2 * Math.PI * 3 * i / 2048)), waves = { pick: n => n === 1000 ? table : null };
  let [x] = held({ wav: 1000 }, 57, 1, waves); assert.ok(power(x, 660) > .1 && power(x, 220) < .01); [x] = held({ wav: 1001 }, 57, 1, waves); assert.ok(power(x, 220) > .1); [x] = held({ wav: 1000 }); assert.ok(power(x, 220) > .1);
});
test('notes, stolen voices and other waves do not click', () => {
  const s = make({ ...clean, tone: .6, atk: .1 }), all = []; for (let k = 0; k < 24; k++) { s.noteOn(45 + (k * 5) % 24); if (k % 3 === 0) s.set('wav', [0, 1, 3][k / 3 % 3]); if (k % 5 === 0) s.noteOff(45 + (k * 5 - 5) % 24); all.push(...run(s, .05)[0]); }
  let j = 0; for (let i = 1; i < all.length; i++) j = Math.max(j, Math.abs(all[i] - all[i - 1])); assert.ok(j < .12, `${j}`);
});
test('every extreme stays finite and in range', () => { let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 70; k++) { const v = {}; for (const n in DEFAULTS) v[n] = n === 'wav' ? Math.floor(rnd() * 4) : n === 'one' ? Math.round(rnd()) : n === 'cont' ? rnd() * 2 - 1 : rnd() < .4 ? 0 : rnd() < .6 ? 1 : rnd(); const s = make(v); [24, 60, 90, 108].forEach(n => s.noteOn(n, 1)); const [l, r] = run(s, .25); assert.ok(l.every(Number.isFinite) && loudest(l) < 5 && loudest(r) < 5, `${loudest(l)} ${JSON.stringify(v)}`); } });
