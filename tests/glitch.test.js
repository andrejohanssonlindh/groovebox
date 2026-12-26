/* The glitch effect, and the settings that effects got when their parts on Mix were made to fold open. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../audio/effects/bus.js';
import { DELAY_STEPS, TapeDelay } from '../audio/effects/delay.js';
import { DRIVES, Shaper } from '../audio/effects/drive.js';
import { GLITCHES, Glitch } from '../audio/effects/glitch.js';
import { Reverb } from '../audio/effects/reverb.js';
import { Engine } from '../audio/engine.js';
import { EFFECTS } from '../js/controls.js';
import { EFFECT_DEFAULTS, newProject } from '../js/patches.js';
import { upgrade } from '../js/upgrade.js';

const SR = 48000, B = 128, C = 16, STEP = SR * 15 / 120, rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length), dB = x => 20 * Math.log10(x);
const tone = k => .5 * Math.sin(k * .03);
/* Runs a glitch over a signal; `each` is called with the step before every chunk */
function through(g, seconds, signal, each = () => {}) { const n = Math.floor(seconds * SR / C) * C, out = new Float32Array(n), l = new Float32Array(C), r = new Float32Array(C); for (let k = 0; k < n; k += C) { each(k / STEP); for (let i = 0; i < C; i++) l[i] = r[i] = signal(k + i); g.process(l, r, C, k / STEP, STEP); out.set(l, k); } return out; }

test('glitch: nothing changes until it is asked for, and all is as before afterwards', () => {
  for (let mode = 0; mode < GLITCHES.length; mode++) {
    const g = new Glitch(SR); g.often = 0; const out = through(g, 4, tone, at => g.hold(mode, at >= 4 && at < 16 ? .6 : null)), off = (a, b) => { let m = 0; for (let k = Math.floor(a * STEP); k < b * STEP; k++) m = Math.max(m, Math.abs(out[k] - tone(k))); return m; };
    assert.ok(off(0, 4) < 1e-6, `${GLITCHES[mode]} before`); assert.ok(off(4, 16) > .1, `${GLITCHES[mode]} does something`); assert.ok(off(17, 31) < 1e-6, `${GLITCHES[mode]} after`);
  }
});
test('glitch: jumps are faded, and the level stays in range', () => {
  for (const [mode, most] of [[0, .035], [1, .035], [2, .045], [3, .035], [5, .06], [6, .035]]) { const g = new Glitch(SR); g.often = 1; g.lasts = .5; g.mode = mode; const out = through(g, 8, tone); let jump = 0, top = 0; for (let k = 1; k < out.length; k++) { jump = Math.max(jump, Math.abs(out[k] - out[k - 1])); top = Math.max(top, Math.abs(out[k])); } assert.ok(jump < most, `${GLITCHES[mode]} ${jump}`); assert.ok(top < .65, `${GLITCHES[mode]} ${top}`); }
});
test('glitch: stutter goes round the bit that was caught, in time', () => {
  const noise = Float32Array.from({ length: SR * 4 }, (_, k) => Math.sin(k * k * .00001) * .5), g = new Glitch(SR); g.often = 0; const out = through(g, 3, k => noise[k], at => g.hold(0, at >= 4 ? .5 : null)), size = Math.round(g.samples), from = 4 * STEP; assert.ok(size === STEP / 3 || size === STEP / 2);
  for (const lap of [1, 2, 5]) { let worst = 0; for (let i = 300; i < size - 10; i++) worst = Math.max(worst, Math.abs(out[from + lap * size + i] - noise[from + i])); assert.ok(worst < .05, `lap ${lap}: ${worst}`); }
});
test('glitch: a brake comes to a stop, and chance follows the knob', () => {
  const g = new Glitch(SR); g.often = 0; const out = through(g, 3, tone, at => g.hold(3, at >= 2 ? 1 : null)); assert.ok(rms(out.slice(5 * STEP, 8 * STEP)) < .001);
  const busy = often => { const x = new Glitch(SR); x.often = often; let on = 0, all = 0; through(x, 60, tone, () => { all++; on += x.on; }); return on / all; }; assert.equal(busy(0), 0); assert.ok(busy(.3) < busy(.6)); assert.ok(busy(1) > .99);
});
test('glitch: only the tracks that are sent there', () => {
  const play = amount => { const e = new Engine(SR, B, ['glod']), p = newProject(true).tracks[1], L = new Float32Array(B), R = new Float32Array(B), out = []; e.message({ t: 'patch', track: 0, values: p.patch }); e.message({ t: 'pattern', track: 0, slot: 0, pattern: p.variations[0] }); e.message({ t: 'effects', values: { ...EFFECT_DEFAULTS, 'glitch.often': 1 } }); e.message({ t: 'set', track: 0, name: 'age', value: 0 }); e.message({ t: 'mix', track: 0, glitch: amount }); e.message({ t: 'play', on: true }); for (let k = 0; k < 1500; k++) { e.render(L, R, B); out.push(...L); } return out; };
  const none = play(0), some = play(1); let apart = 0; none.forEach((x, k) => { apart = Math.max(apart, Math.abs(x - some[k])); }); assert.ok(apart > .1); assert.ok(Math.abs(dB(rms(some) / rms(none))) < 3);
});

test('echo: the new times fall where they say, free time does not follow the tempo', () => {
  const first = set => { const d = new TapeDelay(SR); set(d); d.set('wobble', 0); d.setTempo(120); d.time = d.target; const n = SR * 3, i = new Float32Array(n), l = new Float32Array(n), r = new Float32Array(n); i[0] = 1; d.process(i, i, l, r, n); let at = 0; for (let k = 0; k < n; k++) if (Math.abs(l[k]) > Math.abs(l[at])) at = k; return at; };
  DELAY_STEPS.forEach((steps, k) => assert.ok(Math.abs(first(d => d.set('time', k)) - steps * STEP) < 150, `${steps}`)); assert.ok(Math.abs(first(d => { d.set('way', 1); d.set('free', .5); }) - Math.sqrt(1500) * SR / 1000) < 150);
  assert.equal(EFFECTS['delay.time'].options.length, DELAY_STEPS.length); assert.deepEqual(EFFECTS['delay.time'].order.map(k => DELAY_STEPS[k]), [...DELAY_STEPS].sort((a, b) => a - b));
});
test('echo: dirt and full repeats never run away, and echoes make way', () => {
  const play = (set, seconds = 20) => { const d = new TapeDelay(SR); for (const k in set) d.set(k, set[k]); const n = SR * seconds, i = Float32Array.from({ length: n }, (_, k) => k < SR ? .7 * Math.sin(k * .05) : 0), l = new Float32Array(n), r = new Float32Array(n); d.process(i, i, l, r, n); return l; };
  const wild = play({ repeats: 1, dirt: 1 }); assert.ok(wild.every(x => Math.abs(x) < 3)); assert.ok(rms(wild.slice(-SR)) < rms(wild.slice(SR, 2 * SR)));
  const chunks = way => { const d = new TapeDelay(SR); d.set('duck', way); d.set('repeats', .9); let loud = 0; const l = new Float32Array(C), r = new Float32Array(C), i = new Float32Array(C); for (let k = 0; k < SR * 2; k += C) { for (let j = 0; j < C; j++) i[j] = .4 * Math.sin((k + j) * .05); l.fill(0); r.fill(0); d.process(i, i, l, r, C); loud = rms(l); } return loud; }; assert.ok(chunks(1) < .001 && chunks(0) > .05);
});
test('reverb: it can start later, be thinner and narrower', () => {
  const run = set => { const v = new Reverb(SR); for (const k in set) v.set(k, set[k]); const n = SR, i = new Float32Array(n), l = new Float32Array(n), r = new Float32Array(n); for (let k = 0; k < 400; k++) v.process(i, i, l, r, C); v.process(i, i, l, r, n); i[0] = 1; l.fill(0); r.fill(0); v.process(i, i, l, r, n); return [l, r]; }, start = a => a.findIndex(x => Math.abs(x) > .002);
  const plain = run({}), late = run({ wait: 1 }), mono = run({ width: 0 }), thin = run({ thin: 1 }); assert.ok(Math.abs(start(late[0]) - start(plain[0]) - .3 * SR) < 60, `${start(late[0]) - start(plain[0])}`); assert.ok(mono[0].every((x, k) => Math.abs(x - mono[1][k]) < 1e-6)); assert.ok(rms(thin[0]) < rms(plain[0]));
});
test('drive: every kind is about as loud as the first, and none lets the middle drift', () => {
  const play = (kind, drive) => { const e = new Engine(SR, B, ['glod']), L = new Float32Array(B), R = new Float32Array(B), out = []; e.message({ t: 'effects', values: { 'drive.kind': kind, glue: 0, tape: 0 } }); e.message({ t: 'patch', track: 0, values: newProject(true).tracks[1].patch }); e.message({ t: 'mix', track: 0, drive, delay: 0, reverb: 0 }); for (let k = 0; k < 40; k++) e.render(L, R, B); e.message({ t: 'on', track: 0, note: 45 }); for (let k = 0; k < 375; k++) { e.render(L, R, B); out.push(...L); } return out; };
  for (const drive of [.4, .8]) { const warm = play(0, drive); for (let kind = 1; kind < DRIVES.length; kind++) { const x = play(kind, drive), d = dB(rms(x) / rms(warm)), dc = Math.abs(x.reduce((s, v) => s + v, 0) / x.length); assert.ok(Math.abs(d) < 2, `${DRIVES[kind]} at ${drive}: ${d.toFixed(1)} dB`); assert.ok(dc < .02, `${DRIVES[kind]} ${dc}`); } }
  const s = new Shaper(); for (let k = 0; k < 1000; k++) assert.ok(Math.abs(s.run(k % 4 || 1, Math.sin(k) * 40)) < 3);
});
test('duck: it can follow the beat without a kick drum, and stay down', () => {
  const dips = (from, stay) => { const e = new Engine(SR, B, ['glod']), L = new Float32Array(B), R = new Float32Array(B); e.message({ t: 'effects', values: { 'duck.from': from, 'duck.stay': stay, 'duck.length': .2 } }); e.message({ t: 'clock', bpm: 120, swing: 0 }); e.message({ t: 'play', on: true }); let count = 0, down = 0, was = 0; for (let k = 0; k < 2 * SR / B; k++) { e.render(L, R, B); if (e.dip > .5) down++; if (e.dip > .5 && was <= .5) count++; was = e.dip; } return [count, down]; };
  assert.equal(dips(0, 0)[0], 0); assert.equal(dips(1, 0)[0], 4); assert.equal(dips(2, 0)[0], 8); assert.ok(dips(1, .7)[1] > dips(1, 0)[1] * 2);
});
test('tape: wow bends the pitch without a click, and at zero nothing is delayed', () => {
  const b = new Bus(SR); b.glue = b.tape = b.g = b.t = 0; let last = 0, jump = 0, k = 0; const run = seconds => { let off = 0; for (let n = 0; n < seconds * SR / C; n++) { const l = new Float32Array(C), r = new Float32Array(C); for (let i = 0; i < C; i++) l[i] = r[i] = .3 * Math.sin((k + i) * .02); const dry = l.slice(); b.process(l, r, C); for (let i = 0; i < C; i++) { jump = Math.max(jump, Math.abs(l[i] - last)); last = l[i]; off = Math.max(off, Math.abs(l[i] - dry[i])); } k += C; } return off; };
  assert.ok(run(1) < 1e-6); b.wow = 1; assert.ok(run(3) > .1); b.wow = 0; run(2); assert.ok(run(1) < 1e-6); assert.ok(jump < .02, `${jump}`);
});
test('jams from before these settings open with them at rest', () => {
  const old = structuredClone(newProject(true)); for (const k of Object.keys(old.effects)) if (!['delay.time', 'delay.repeats', 'delay.tone', 'delay.wobble', 'reverb.type', 'reverb.decay', 'reverb.tone', 'duck.length', 'glue', 'tape'].includes(k)) delete old.effects[k]; old.effects['delay.time'] = 4; old.tracks.forEach(t => { delete t.glitch; });
  const { project } = upgrade({ project: old }); assert.deepEqual(project.effects, { ...EFFECT_DEFAULTS, 'delay.time': 4 }); assert.ok(project.tracks.every(t => t.glitch === 0)); assert.deepEqual(Object.keys(EFFECTS).sort(), Object.keys(EFFECT_DEFAULTS).sort());
});
