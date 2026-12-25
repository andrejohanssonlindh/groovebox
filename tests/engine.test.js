import test from 'node:test';
import assert from 'node:assert/strict';
import './reference/glod-original.js';
import { Glod } from '../audio/instruments/glod.js';
import { Engine } from '../audio/engine.js';
import { Limiter } from '../audio/limiter.js';

const SR = 48000, B = 128;
const peakOf = a => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

// Plays the same notes and knob moves on both and returns the largest difference
function compare(patch) {
  const old = new globalThis.GlodEngine(SR), neu = new Glod(SR), a = new Float32Array(B), b = new Float32Array(B);
  let seed = 7; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const down = new Set(); let diff = 0, peak = 0;
  const set = v => { old.msg({ t: 'p', v }); for (const k in v) neu.set(k, v[k]); };
  set(patch);
  for (let i = 0; i < 6 * SR / B; i++) {
    if (i % 40 === 0) {
      const note = 36 + Math.floor(rand() * 30);
      if (down.size > 3 || (down.size && rand() < .45)) { const k = [...down][Math.floor(rand() * down.size)]; down.delete(k); old.msg({ t: 'off', n: k }); neu.noteOff(k); }
      else { down.add(note); old.msg({ t: 'on', n: note }); neu.noteOn(note); }
    }
    if (i % 90 === 0) set({ cut: rand(), emp: rand() * .9, drv: rand() });
    if (i % 300 === 0) { const v = rand() * 2 - 1; old.msg({ t: 'bend', v }); neu.set('bend', v); }
    old.render(a, B); neu.render(b, B);
    for (let j = 0; j < B; j++) { diff = Math.max(diff, Math.abs(a[j] - b[j])); peak = Math.max(peak, Math.abs(a[j])); }
  }
  return { diff, peak };
}

for (let mode = 0; mode < 6; mode++) test(`Glöd sounds the same as the original, voice mode ${mode}`, () => {
  const { diff, peak } = compare({ mode, o1wav: mode, o2wav: (mode + 2) % 6, o3wav: (mode + 4) % 6, o2on: mode === 5 ? 0 : 1, noise: .2, pink: mode % 2, glide: mode * .15, depth: .4, lwav: mode % 4, lpit: 1, lflt: 1, rel: mode % 3 ? 1 : 0 });
  assert.ok(peak > .1, `audible, peak ${peak}`);
  assert.ok(diff < 1e-7, `largest difference ${diff}`);
});

test('a key sounds, stays below the ceiling and fades to near silence', () => {
  const e = new Engine(SR), l = new Float32Array(B), r = new Float32Array(B), run = s => { let p = 0; for (let i = 0; i < s * SR / B; i++) { e.render(l, r, B); p = Math.max(p, peakOf(l), peakOf(r)); } return p; };
  e.message({ t: 'on', track: 1, note: 45 }); const loud = run(1);
  e.message({ t: 'off', track: 1, note: 45 }); run(4); const quiet = run(1);
  assert.ok(loud > .1 && loud <= .951, `peak ${loud}`); assert.ok(quiet < .001, `tail ${quiet}`);
});

test('the limiter holds the ceiling and survives broken numbers', () => {
  const lim = new Limiter(SR), l = Float32Array.from({ length: 4800 }, (_, i) => 6 * Math.sin(i * .05)), r = l.slice(); l[100] = NaN; r[200] = Infinity;
  lim.process(l, r, l.length);
  assert.ok(l.every(Number.isFinite) && r.every(Number.isFinite)); assert.ok(Math.max(peakOf(l), peakOf(r)) <= .9501);
});

test('stress rig: steady level at any count, no jumps when the count changes', () => {
  const e = new Engine(SR), l = new Float32Array(B), r = new Float32Array(B); let last = 0, jump = 0; const levels = [];
  for (const count of [1, 9, 20, 4]) {
    e.message({ t: 'stress', count }); let sum = 0, n = 0;
    for (let i = 0; i < 4 * SR / B; i++) { e.render(l, r, B); for (let j = 0; j < B; j++) { jump = Math.max(jump, Math.abs(l[j] - last)); last = l[j]; if (i > 2 * SR / B) { sum += l[j] * l[j]; n++; } } }
    levels.push(Math.sqrt(sum / n));
  }
  assert.ok(Math.min(...levels) > .02 && Math.max(...levels) / Math.min(...levels) < 4, `levels ${levels}`);
  assert.ok(jump < .4, `largest jump ${jump}`);
  e.message({ t: 'stress', count: null }); assert.equal(e.rig, null);
});
