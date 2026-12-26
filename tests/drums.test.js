/* The characters of the drums, and the knobs that shape any of them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS } from '../audio/instruments/drum-characters.js';
import { Drums, SHAPE, SOUNDS } from '../audio/instruments/drums.js';
import { Drums as Before } from './reference/drums-original.js';
import * as box from '../js/box.js';
import { CONTROLS } from '../js/controls.js';
import { FACTORY, newProject } from '../js/patches.js';
import { Store } from '../js/store.js';
import { LATEST, upgrade } from '../js/upgrade.js';

const SR = 48000, energy = (o, from = 0, to = o.length / SR) => { let s = 0; for (let i = Math.floor(from * SR); i < to * SR; i++) s += o[i] * o[i]; return s; };
const peakOf = o => o.reduce((m, x) => Math.max(m, Math.abs(x)), 0), rough = o => { let hi = 0, all = 0; for (let i = 1; i < o.length; i++) { hi += (o[i] - o[i - 1]) ** 2; all += o[i] ** 2; } return hi / all; };
const hit = (k, values = {}, seconds = 1, accent = 0, d = new Drums(SR)) => { for (const f in values) d.set(`${SOUNDS[k]}.${f}`, values[f]); const o = new Float32Array(seconds * SR); d.noteOn(k, accent); d.render(o, o.length); return o; };
/* How often a decaying tone goes round, from a to b seconds */
const pitch = (o, a, b) => { const at = []; for (let i = Math.floor(a * SR) + 1; i < b * SR; i++) if (o[i - 1] < 0 && o[i] >= 0) at.push(i - o[i] / (o[i] - o[i - 1])); return SR * (at.length - 1) / (at.at(-1) - at[0]); };

test('the first character, unshaped, is sample for sample the drum it was', () => {
  for (const { values } of FACTORY.drums.slice(0, 8)) {
    const now = new Drums(SR), was = new Before(SR), a = new Float32Array(SR / 4), b = new Float32Array(SR / 4);
    for (const k in values) { now.set(k, values[k]); was.set(k, values[k]); }
    for (let n = 0; n < 24; n++) { for (const d of [now, was]) { d.noteOn(n % 8, n % 3 ? 0 : 1); d.noteOn(n * 5 % 8); } now.render(a, a.length); was.render(b, b.length); assert.deepEqual(a, b); }
  }
});
test('every character is heard, dies away and stays in range, also at the ends of every knob', () => {
  for (let k = 0; k < 8; k++) for (let kind = 0; kind < CHARACTERS; kind++) for (const v of [0, .5, 1]) for (const s of [-1, 0, 1]) {
    const o = hit(k, { kind, tune: v, decay: v, tone: v, own: v, snap: s, slide: s, filter: s * .6, hold: Math.abs(s), crush: Math.abs(s) }, 8, 1), what = `${SOUNDS[k]} ${kind} at ${v}, ${s}`;
    assert.ok(o.every(Number.isFinite), what); assert.ok(peakOf(o) <= 1, what); assert.ok(peakOf(o) > (s > 0 ? .015 : .03), `${what}: ${peakOf(o)}`); assert.ok(peakOf(o.subarray(7.9 * SR)) < 1e-4, `${what} rings on`);
  }
});
test('the characters of a drum are about as loud as each other, and clearly different', () => {
  const loud = o => { let best = 0; for (let i = 0; i + 3840 < o.length; i += 480) { let s = 0; for (let j = i; j < i + 3840; j++) s += (o[j + 1] - .97 * o[j]) ** 2 * 4 + o[j] ** 2 * .3; best = Math.max(best, s); } return best; };
  for (let k = 0; k < 8; k++) {
    const all = Array.from({ length: CHARACTERS }, (_, kind) => hit(k, { kind })), l = all.map(o => 10 * Math.log10(loud(o))); assert.ok(Math.max(...l) - Math.min(...l) < 12, `${SOUNDS[k]}: ${l.map(x => x.toFixed(1))}`);
    // each has its own balance of dull and bright, and its own length
    const marks = all.map(o => { let sum = 0, at = 0; for (let i = 0; i < o.length; i++) { sum += o[i] ** 2; at += i * o[i] ** 2; } return [Math.log2(rough(o)), Math.log2(at / sum)]; });
    for (let a = 0; a < CHARACTERS; a++) for (let b = 0; b < a; b++) assert.ok(Math.hypot(marks[a][0] - marks[b][0], marks[a][1] - marks[b][1]) > .3, `${SOUNDS[k]} ${a} and ${b}`);
  }
});
test('snap adds a click to the right and softens to the left', () => {
  const at = snap => energy(hit(0, { snap }), 0, .003), bright = snap => { const o = hit(0, { snap }).subarray(0, 144); return rough(o) * energy(o); }; assert.ok(bright(1) > bright(0) * 4); assert.ok(at(-1) < at(0) * .1); assert.ok(energy(hit(3, { snap: -1 })) > 0);
});
test('hold keeps the body up before it falls', () => {
  for (const k of [0, 1, 2, 3, 5, 7]) for (let kind = 0; kind < CHARACTERS; kind++) { const at = hold => energy(hit(k, { hold, kind, decay: .3 }), .15, .3); assert.ok(at(1) > at(0) * 2, `${SOUNDS[k]} ${kind}`); }
});
test('slide starts above or below and ends on the tuning', () => {
  const v = { decay: 1, own: 0, tone: 0 }, tom = slide => hit(5, { ...v, slide }), end = pitch(tom(0), .6, .9);
  for (const s of [1, -1]) assert.ok(Math.abs(pitch(tom(s), .9, .99) / end - 1) < .05, `${pitch(tom(s), .9, .99)} ${end}`);
  assert.ok(pitch(tom(1), .03, .12) > end * 1.8); assert.ok(pitch(tom(-1), .03, .2) < end * .75);
});
test('the filter takes away the top or the bottom, and crush makes it rough', () => {
  assert.ok(energy(hit(3, { filter: -.8 })) < energy(hit(3)) * .1); assert.ok(energy(hit(0, { filter: .8 })) < energy(hit(0)) * .1);
  assert.ok(rough(hit(0, { filter: -.5 })) < rough(hit(0))); assert.ok(rough(hit(0, { crush: .8, tone: 0 })) > 5 * rough(hit(0, { tone: 0 })));
});
test('a knob turned while a drum rings waits for the next hit, in every character', () => {
  for (let k = 0; k < 8; k++) for (let kind = 0; kind < CHARACTERS; kind++) {
    const run = change => { const d = new Drums(SR), o = new Float32Array(SR / 4); d.set(`${SOUNDS[k]}.kind`, kind); d.noteOn(k); d.render(o, 960); if (change) for (const f of ['kind', 'tune', 'snap', 'hold', 'slide', 'filter', 'crush']) d.set(`${SOUNDS[k]}.${f}`, 1); d.render(o, o.length); return o; };
    assert.deepEqual(run(true), run(false));
  }
});
test('a value between two characters picks the nearest one', () => { assert.deepEqual(hit(1, { kind: 1.6 }), hit(1, { kind: 2 })); assert.deepEqual(hit(1, { kind: 99 }), hit(1, { kind: 3 })); });

test('every drum has the same shaping controls, and every kit says what they are', () => {
  for (const s of SOUNDS) for (const f in SHAPE) { const c = CONTROLS.drums[`${s}.${f}`]; assert.ok(c, `${s}.${f}`); assert.equal(c.high, f === 'kind' ? CHARACTERS - 1 : 1); for (const { name, values } of FACTORY.drums) assert.ok(values[`${s}.${f}`] >= c.low && values[`${s}.${f}`] <= c.high, `${name} ${s}.${f}`); }
  assert.equal(new Set(FACTORY.drums.map(k => k.name)).size, FACTORY.drums.length);
});
const withoutShape = patch => Object.fromEntries(Object.entries(patch).filter(([k]) => !(k.split('.')[1] in SHAPE)));
test('a jam from before gets neutral shaping and keeps everything else', () => {
  const p = newProject(true), old = structuredClone(p); old.version = 9; old.tracks[0].patch = withoutShape(old.tracks[0].patch); old.tracks[0].patch['snare.tune'] = .77;
  const now = upgrade({ project: old }).project; assert.equal(now.version, LATEST); const { patch } = now.tracks[0];
  for (const s of SOUNDS) for (const f in SHAPE) assert.equal(patch[`${s}.${f}`], 0); assert.equal(patch['snare.tune'], .77); assert.deepEqual(Object.keys(patch).sort(), Object.keys(p.tracks[0].patch).sort()); assert.deepEqual(now.tracks[0].variations, old.tracks[0].variations);
});
test('a kit saved before this sounds the same after a kit with other characters', () => {
  const store = new Store(newProject(true)); box.initBox(store); box.setControl(0, 'snare.kind', 2); box.setControl(0, 'kick.crush', .5);
  box.loadPatch(0, { name: 'Mine', values: withoutShape(FACTORY.drums[1].values) }); for (const s of SOUNDS) for (const f in SHAPE) assert.equal(box.track(0).patch[`${s}.${f}`], 0);
});
