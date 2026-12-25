/* Each drum's own way through the mix, and how long a duck lasts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { duckTime } from '../audio/effects/duck.js';
import { Engine } from '../audio/engine.js';
import { SOUNDS } from '../audio/instruments/drums.js';
import { upgrade } from '../js/upgrade.js';
import { Store } from '../js/store.js';
import * as box from '../js/box.js';
import { newProject } from '../js/patches.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), KICK = 0, SNARE = 1;
const make = (list = ['drums']) => { const e = new Engine(SR, B, list); for (const [name, value] of [['glue', 0], ['tape', 0]]) e.message({ t: 'effects', values: { [name]: value } }); return e; };
const set = (e, name, value, track = 0) => e.message({ t: 'set', track, name, value });
const dry = e => { for (const s of SOUNDS) for (const f of ['drive', 'delay', 'reverb', 'duck']) set(e, `${s}.${f}`, 0); e.message({ t: 'mix', track: 0, drive: 0, delay: 0, reverb: 0, duck: 0 }); };
const run = (e, seconds) => { const l = [], r = []; for (let i = 0; i < seconds * SR / B; i++) { e.render(L, R, B); l.push(...L); r.push(...R); } return { l, r }; };
const energy = (a, from = 0, to = a.length / SR) => a.slice(from * SR, to * SR).reduce((s, x) => s + x * x, 0);
const hit = (note, prepare = () => {}, seconds = 1.6) => { const e = make(); dry(e); prepare(e); run(e, .3); e.message({ t: 'on', track: 0, note }); return run(e, seconds); };

test('reverb on the snare is heard on the snare and leaves the kick exactly as it was', () => {
  const wet = e => set(e, 'snare.reverb', 1);
  assert.ok(energy(hit(SNARE, wet).l, .9) > 50 * energy(hit(SNARE).l, .9) + 1e-6);
  assert.deepEqual(hit(KICK, wet).l, hit(KICK).l);
});
test('each drum has its own place from left to right', () => {
  const both = e => { set(e, 'kick.pan', 0); set(e, 'snare.pan', 1); }, k = hit(KICK, both, .4), s = hit(SNARE, both, .4);
  assert.ok(energy(k.l) > 20 * energy(k.r)); assert.ok(energy(s.r) > 20 * energy(s.l));
});
test('the kick ducks the other drums but never itself, and the time to come back can be set', () => {
  const metal = (amount, length, kick) => { const e = make(); dry(e); set(e, 'metal.duck', amount); set(e, 'metal.decay', 1); set(e, 'kick.level', 0); e.message({ t: 'effects', values: { 'duck.length': length } }); run(e, .3); e.message({ t: 'on', track: 0, note: 7 }); run(e, .1); if (kick) e.message({ t: 'on', track: 0, note: KICK }); return run(e, .5).l; };
  const plain = energy(metal(1, .4, false), .02, .12); assert.ok(energy(metal(1, .4, true), .02, .12) < plain * .5); assert.ok(energy(metal(1, 1, true), .15, .35) < energy(metal(1, 0, true), .15, .35) * .6);
  assert.deepEqual(hit(KICK, e => e.message({ t: 'mix', track: 0, duck: 1 })).l, hit(KICK).l); assert.ok(duckTime(0) < .1 && duckTime(1) > .9);
});
test('a jam from the last version sounds as it did: every drum starts with what all of them had', () => {
  const p = newProject(true), i = p.tracks.findIndex(t => t.type === 'drums'), old = structuredClone(p); old.version = 7; delete old.effects['duck.length'];
  Object.assign(old.tracks[i], { drive: .3, delay: .1, reverb: .4, duck: .2 }); for (const k in old.tracks[i].patch) if (/\.(pan|drive|delay|reverb|duck)$/.test(k)) delete old.tracks[i].patch[k];
  const t = upgrade({ project: old }).project.tracks[i]; for (const s of SOUNDS) assert.deepEqual([t.patch[`${s}.pan`], t.patch[`${s}.drive`], t.patch[`${s}.delay`], t.patch[`${s}.reverb`]], [.5, .3, .1, .4]);
  assert.equal(t.patch['snare.duck'], .2); assert.ok(!('kick.duck' in t.patch)); assert.deepEqual([t.drive, t.delay, t.reverb, t.duck], [0, 0, 0, 0]); assert.deepEqual(t.variations, old.tracks[i].variations);
});
test('the mix page moves all drums together and keeps their proportions', () => {
  const p = newProject(true), i = p.tracks.findIndex(t => t.type === 'drums'), store = new Store(p); box.initBox(store);
  const start = { ...box.track(i).patch }; for (const s of SOUNDS) start[`${s}.reverb`] = 0; start['snare.reverb'] = .8; start['clap.reverb'] = .4; store.change('x', [{ kind: 'patch', track: i, value: { values: start, name: 'x' } }], 'x');
  const now = () => [box.track(i).patch['snare.reverb'], box.track(i).patch['clap.reverb'], box.track(i).patch['kick.reverb']].map(v => +v.toFixed(3));
  assert.equal(box.amount(i, 'reverb'), .8); box.setAmount(i, 'reverb', .4); assert.deepEqual(now(), [.4, .2, 0]); box.setAmount(i, 'reverb', 0); box.setAmount(i, 'reverb', .6); assert.deepEqual(now(), [.6, .3, 0]);
});

test('a sampler track from the last version keeps its pads, and only the tuned ones play as tape', () => {
  const p = newProject(true), i = p.tracks.findIndex(t => t.type === 'sampler'), old = structuredClone(p), t = old.tracks[i], was = ['start', 'end', 'tune', 'tone', 'decay', 'level', 'mode', 'back']; old.version = 8;
  t.patch = Object.fromEntries(Object.entries(t.patch).filter(([k]) => was.includes(k.split('.')[1]))); Object.assign(t.patch, { 'pad2.tune': .5, 'pad3.start': .2 }); t.samples[1] = { id: 'aaaaaaaa1', name: 'Room' }; t.variations[0] = { bars: 1, steps: [], motion: { 'pad4.tune': [.1] } };
  const now = upgrade({ project: old }).project.tracks[i]; for (const k in t.patch) assert.equal(now.patch[k], t.patch[k]); assert.deepEqual(now.samples, t.samples); assert.deepEqual(Object.keys(now.patch).sort(), Object.keys(p.tracks[i].patch).sort());
  assert.deepEqual([1, 2, 3, 4].map(k => now.patch[`pad${k}.way`]), [1, 0, 1, 0]);
});
