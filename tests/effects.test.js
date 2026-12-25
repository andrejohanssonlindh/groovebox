import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { TapeDelay } from '../audio/effects/delay.js';
import { Performance } from '../audio/effects/performance.js';
import { Reverb } from '../audio/effects/reverb.js';
import { EFFECT_DEFAULTS, newProject } from '../js/patches.js';
import { LATEST, upgrade } from '../js/upgrade.js';

const SR = 48000, B = 128, peakOf = a => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0), rmsOf = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length), decibels = x => 20 * Math.log10(x);
const impulse = (fx, seconds) => { const n = SR * seconds, i = new Float32Array(n), l = new Float32Array(n), r = new Float32Array(n); i[0] = 1; fx.process(i, i, l, r, n); return [l, r]; };

/* The starter jam, played for some seconds after the given messages */
function jam(messages = [], slots = [1, 1], effects = EFFECT_DEFAULTS) {
  const e = new Engine(SR), p = newProject(true), L = new Float32Array(B), R = new Float32Array(B);
  p.tracks.forEach((t, i) => { const { level, pan, drive, duck, delay, reverb } = t; e.message({ t: 'patch', track: i, values: t.patch }); e.message({ t: 'mix', track: i, level, pan, drive, duck, delay, reverb }); t.variations.forEach((pattern, slot) => e.message({ t: 'pattern', track: i, slot, pattern })); e.message({ t: 'jump', track: i, slot: slots[i] }); });
  e.message({ t: 'effects', values: effects }); e.message({ t: 'clock', bpm: 104, swing: .12, age: .4 }); messages.forEach(m => e.message(m)); e.message({ t: 'play', on: true });
  const run = seconds => { const out = new Float32Array(Math.floor(seconds * SR / B) * B); for (let k = 0; k < out.length; k += B) { e.render(L, R, B); out.set(L, k); } return out; };
  return { e, run };
}

test('delay: the first echo lands on time and each is softer and darker', () => {
  const d = new TapeDelay(SR); d.set('time', 3); d.set('wobble', 0); d.setTempo(120); d.time = d.target; const [l, r] = impulse(d, 3), at = (a, k) => a.slice((k * .5 - .02) * SR, (k * .5 + .03) * SR), bright = a => { let h = 0; for (let i = 1; i < a.length; i++) h += (a[i] - a[i - 1]) ** 2; return h / a.reduce((s, x) => s + x * x, 0); };
  const first = at(l, 1), where = first.findIndex(x => Math.abs(x) === peakOf(first)) - .02 * SR; assert.ok(Math.abs(where) < 150, `${where} samples off`);
  assert.ok(peakOf(at(r, 2)) < peakOf(first)); assert.ok(bright(at(l, 3)) < bright(first));
});
test('delay: full repeats with a throw never run away', () => { const d = new TapeDelay(SR); d.set('repeats', 1); d.boost = .95; const n = SR * 40, i = Float32Array.from({ length: n }, (_, k) => k < SR ? Math.sin(k * .05) : 0), l = new Float32Array(n), r = new Float32Array(n); d.process(i, i, l, r, n); assert.ok(peakOf(l) < 2); assert.ok(peakOf(l.slice(-SR)) < peakOf(l.slice(SR, 2 * SR))); });
for (const type of [0, 1]) test(`reverb ${type ? 'spring' : 'plate'}: dies away at any setting, and both sides are alike`, () => {
  for (const decay of [0, .5, 1]) for (const tone of [0, 1]) { const v = new Reverb(SR); v.mix = type; v.set('type', type); v.set('decay', decay); v.set('tone', tone); const [l, r] = impulse(v, 10); assert.ok(peakOf(l) < 1); assert.ok(peakOf(l.slice(-SR)) < 1e-3 * peakOf(l)); assert.ok(Math.abs(decibels(rmsOf(l) / rmsOf(r))) < 2.5, `${decibels(rmsOf(l) / rmsOf(r))} dB between sides`); }
});
for (const slots of [[0, 0], [1, 1], [2, 2]]) test(`effects change the sound, not the loudness: variation ${slots[0] + 1}`, () => {
  const wet = rmsOf(jam([], slots).run(8)), off = { ...EFFECT_DEFAULTS, glue: 0, tape: 0 }, none = { drive: 0, duck: 0, delay: 0, reverb: 0 }, dry = rmsOf(jam([0, 1].map(track => ({ t: 'mix', track, ...none })), slots, off).run(8));
  assert.ok(Math.abs(decibels(wet / dry)) < 2, `${decibels(wet / dry)} dB`);
});
test('comparing without effects keeps the loudness', () => { const { e, run } = jam([{ t: 'effects', values: { glue: 1, tape: 1 } }]); run(20); const wet = rmsOf(run(8)); e.message({ t: 'plain', on: true }); run(.5); const plain = rmsOf(run(8)); assert.ok(Math.abs(decibels(wet / plain)) < 1, `${decibels(wet / plain)} dB`); });
test('a kick pushes a ducked track down and lets it back', () => { const { e, run } = jam(); e.message({ t: 'play', on: false }); run(2); e.message({ t: 'on', track: 0, note: 0 }); run(.02); assert.ok(e.dip > .7, `${e.dip}`); run(.5); assert.ok(e.dip < .05); });

test('drop silences the music, the clock runs on, and it comes back', () => {
  const { e, run } = jam([{ t: 'mix', track: 0, delay: 0, reverb: 0 }, { t: 'mix', track: 1, delay: 0, reverb: 0 }, { t: 'clock', age: 0 }]); run(4); const step = e.seq.step; e.message({ t: 'perform', name: 'drop', amount: 1 }); run(1.5); assert.ok(peakOf(run(.5)) < .02); assert.ok(e.seq.step > step + 10); e.message({ t: 'perform', name: 'drop', amount: null }); assert.ok(peakOf(run(1)) > .1);
});
test('repeat goes round the same steps and lands where the music would have been', () => {
  for (const [amount, length] of [[4, 4], [2, 2], [1, 1], [.5, 1]]) {
    const { e, run } = jam(); const seen = []; while (e.seq.step < 6) run(.003); e.message({ t: 'perform', name: 'repeat', amount }); e.onevent = m => { if (m.t === 'step') seen.push(m.steps[0]); }; while (e.seq.step < 20) run(.003);
    assert.equal(new Set(seen).size, length, `${amount}: ${seen}`); e.message({ t: 'perform', name: 'repeat', amount: null }); seen.length = 0; while (e.seq.step < 22) run(.003); assert.deepEqual(seen, [5, 6]);
  }
});
test('held effects are transparent when nobody touches them, and leave without a click', () => {
  const p = new Performance(SR), tone = k => .5 * Math.sin(k * .02); let k = 0, last = 0, jump = 0; const run = blocks => { const out = []; for (let b = 0; b < blocks; b++) { const l = Float32Array.from({ length: 16 }, () => tone(k++)), r = l.slice(); p.process(l, r, 16); for (const x of l) { jump = Math.max(jump, Math.abs(x - last)); last = x; } out.push(...l); } return out; };
  const clean = run(100); assert.ok(clean.every((x, i) => Math.abs(x - tone(i)) < 1e-6)); jump = 0;
  for (const v of [-1, 1, .3, 0]) { p.filter = v; run(1500); } assert.ok(jump < .06, `jump ${jump}`); p.crush = 1; run(500); p.crush = 0; run(3000); const from = k, after = run(50); assert.ok(after.every((x, i) => Math.abs(x - tone(from + i)) < 1e-6));
});
test('a jam saved by the first version opens with its music untouched', () => {
  const now = newProject(true), old = structuredClone(now); old.version = 1; old.tracks.length = 2; delete old.effects; old.tracks.forEach(t => { delete t.drive; delete t.duck; delete t.delay; delete t.reverb; t.level = .6; });
  const { project, userPatches } = upgrade({ project: old, userPatches: [1] }); assert.equal(project.version, LATEST); assert.deepEqual(userPatches, [1]); assert.deepEqual(project.tracks.map(t => t.type), ["drums", "glod"], "tracks that were never used are gone"); assert.equal(new Set(project.tracks.map(t => t.id)).size, 2); project.tracks.slice(0, 2).forEach((t, i) => { assert.equal(t.level, .6); assert.deepEqual(t.variations, now.tracks[i].variations); assert.ok(Number.isFinite(t.reverb)); });
  assert.equal(upgrade({ project: { version: 99 } }), null); assert.equal(upgrade(undefined), null);
});
