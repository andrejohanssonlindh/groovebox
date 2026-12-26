/* Effects that a track has to itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { memoryOf, OWN } from '../audio/own.js';
import * as box from '../js/box.js';
import { canLock, canWave, settingsOf } from '../js/controls.js';
import { backup, readBackup } from '../js/files.js';
import { EFFECT_DEFAULTS, makeTrack, newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';
import { Store } from '../js/store.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const own = (e, track, list, fx = {}) => { e.message({ t: 'patch', track, values: Object.fromEntries(Object.entries({ ...EFFECT_DEFAULTS, ...fx }).map(([k, v]) => [`fx.${k}`, v])) }); e.message({ t: 'own', track, list }); };
const mix = (e, track, values) => e.message({ t: 'mix', track, level: .7, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0, glitch: 0, ...values });
function make(types, effects = {}) { const e = new Engine(SR, B, types); types.forEach((t, track) => { e.message({ t: 'patch', track, values: makeTrack(t).patch }); e.message({ t: 'set', track, name: 'age', value: 0 }); mix(e, track, {}); }); e.message({ t: 'effects', values: { ...EFFECT_DEFAULTS, glue: 0, tape: 0, ...effects } }); e.message({ t: 'clock', bpm: 120, swing: 0, age: 0 }); return e; }
const run = (e, seconds, each = () => {}) => { const out = []; for (let k = 0; k < seconds * SR / B; k++) { each(k * B / SR); e.render(L, R, B); out.push(...L); } return out; };
const groove = (e, track, n = 45) => e.message({ t: 'pattern', track, slot: 0, pattern: P.addNote(P.addNote(P.addNote(null, 0, n), 3, n + 7), 8, n) });

test('its own with the same settings sounds like the shared one', () => {
  const play = list => { const e = make(['drums', 'glod'], { 'delay.wobble': 0, 'drive.kind': 1, 'drive.tone': .4 }); e.message({ t: 'pattern', track: 0, slot: 0, pattern: P.addNote(null, 0, 0) }); groove(e, 1); mix(e, 1, { drive: .5, duck: .8, delay: .6, reverb: .5 }); own(e, 1, list, { 'delay.wobble': 0, 'drive.kind': 1, 'drive.tone': .4 }); e.delay.time = e.delay.target; e.message({ t: 'play', on: true }); return run(e, 3); };
  const shared = play([]); for (const u of ['delay', 'reverb', 'drive', 'duck']) { const mine = play([u]); let off = 0; shared.forEach((x, k) => { off = Math.max(off, Math.abs(x - mine[k])); }); assert.ok(off < 2e-3, `${u}: ${off}`); }
});
test('two tracks have echoes at different times, and the third stays with Mix', () => {
  const at = track => { const e = make(['glod', 'glod', 'glod']); for (const t of [0, 1, 2]) { mix(e, t, { delay: .9 }); e.message({ t: 'patch', track: t, values: { rel: 0, dec: 0, sus: 0, gate: .1 } }); } own(e, 0, ['delay'], { 'delay.time': 3 }); own(e, 1, ['delay'], { 'delay.way': 1, 'delay.free': .75 }); const seen = [e.tracks[0].own.delay.fx.time, e.tracks[1].own.delay.fx.time, e.delay.target]; return seen[track] / SR; };
  assert.ok(Math.abs(at(0) - .5) < 1e-6); assert.ok(Math.abs(at(1) - .001 * 1500 ** .75) < 1e-6); assert.ok(Math.abs(at(2) - .375) < 1e-6);
  const e = make(['glod', 'glod']); mix(e, 0, { delay: .9 }); mix(e, 1, { delay: .9 }); own(e, 0, ['delay']); e.message({ t: 'on', track: 0, note: 45 }); run(e, .5); assert.ok(rms(e.tracks[0].own.delay.fx.l) > 0); assert.ok(rms(e.delay.l) < 1e-9, 'nothing of it in the shared one');
  e.message({ t: 'clock', bpm: 60 }); assert.equal(e.tracks[0].own.delay.fx.target, .75 * SR, 'follows the tempo');
});
test('turning it on and off while it sounds makes no click, and what rings goes on ringing', () => {
  const play = change => { const e = make(['glod']); e.message({ t: 'patch', track: 0, values: { cut: .3, noise: 0 } }); mix(e, 0, { delay: .6, reverb: .5 }); e.message({ t: 'on', track: 0, note: 33 }); run(e, 1); let last = L[B - 1], jump = 0; for (const x of run(e, 2, s => { if (change) { if (s > .4 && s < .403) own(e, 0, OWN, { 'delay.way': 1, 'reverb.type': 1, 'duck.from': 1 }); if (s > 1.2 && s < 1.203) own(e, 0, []); } })) { jump = Math.max(jump, Math.abs(x - last)); last = x; } return jump; };
  assert.ok(play(true) < play(false) * 1.6 + .01, `${play(true)} ${play(false)}`);
  const e = make(['glod', 'drums']); mix(e, 0, { delay: .9 }); own(e, 0, ['delay'], { 'delay.repeats': .8 }); e.message({ t: 'on', track: 0, note: 45 }); run(e, .4); e.message({ t: 'off', track: 0, note: 45 }); e.message({ t: 'tracks', rev: 1, list: [{ id: '1', type: 'drums' }] }); run(e, .7); assert.equal(e.leaving.length, 0); assert.ok(rms(run(e, .5)) > .001, 'the echoes of a removed track'); run(e, 25); assert.equal(e.tails.length, 0, 'and then they are gone');
});
test('an effect sleeps while there is nothing to hear, and wakes up at once', () => {
  const e = make(['glod']); mix(e, 0, { delay: .8, reverb: .8, glitch: 1 }); own(e, 0, OWN, { 'delay.repeats': .2, 'reverb.decay': 0 }); const { own: x } = e.tracks[0]; run(e, .1); assert.equal(x.ringing, false); e.message({ t: 'on', track: 0, note: 45 }); run(e, .1); assert.ok(x.delay.awake && x.reverb.awake && x.glitch.awake); e.message({ t: 'off', track: 0, note: 45 }); run(e, 20); assert.equal(x.ringing, false);
});
test('memory made outside is used, and a unit that is there already keeps its own', () => {
  const e = make(['poly']), memory = Object.fromEntries(['delay', 'glitch'].map(u => [u, [new Float32Array(memoryOf(u, SR)), new Float32Array(memoryOf(u, SR))]])); e.message({ t: 'own', track: 0, list: ['delay', 'glitch'], memory }); const { delay, glitch } = e.tracks[0].own; assert.equal(delay.fx.l, memory.delay[0]); assert.equal(glitch.fx.r, memory.glitch[1]); e.message({ t: 'own', track: 0, list: [] }); e.message({ t: 'own', track: 0, list: ['delay'] }); assert.equal(e.tracks[0].own.delay, delay);
});
test('its own ducking and drive leave the other tracks alone', () => {
  const e = make(['glod', 'glod']); own(e, 0, ['duck', 'drive'], { 'duck.from': 1, 'drive.kind': 2 }); e.message({ t: 'play', on: true }); let top = 0; run(e, .3, () => { top = Math.max(top, e.tracks[0].own.dip(e.dip)); assert.equal(e.tracks[1].own.dip(e.dip), 0); }); assert.ok(top > .7); assert.equal(e.tracks[0].own.driver.kind, 2); assert.equal(e.tracks[1].own.driver.kind, 0);
});
test('steps and LFOs reach the settings', () => {
  assert.ok(canLock('glod', 'fx.delay.time') && canLock('sampler', 'fx.glitch.mode') && !canLock('drums', 'fx.delay.time') && canWave('drums', 'fx.delay.free') && !canWave('glod', 'fx.delay.time') && !canWave('glod', 'fx.glue'));
  const e = make(['glod']); own(e, 0, ['delay', 'glitch']); const { delay, glitch } = e.tracks[0].own; e.message({ t: 'pattern', track: 0, slot: 0, pattern: P.setLock(P.setLock(P.addNote(P.addNote(null, 2, 45), 4, 45), 2, 'fx.glitch.mode', 5), 2, 'fx.delay.repeats', .9) }); e.message({ t: 'play', on: true });
  while (e.seq.step < 2) e.render(L, R, B); assert.deepEqual([glitch.fx.mode, delay.fx.repeats], [5, .9]); while (e.seq.step < 4) e.render(L, R, B); assert.deepEqual([glitch.fx.mode, delay.fx.repeats], [0, .45]);
  e.message({ t: 'lfos', track: 0, list: [{ to: 'fx.delay.tone', shape: 0, rate: .7, depth: 1, sync: false, again: false, low: 0, high: 1 }] }); let low = 9, high = -9; run(e, 1, () => { low = Math.min(low, delay.fx.tone); high = Math.max(high, delay.fx.tone); }); assert.ok(high - low > .8);
});
test('through the box: starts as on Mix, goes its own way, is remembered, and is in a backup', async () => {
  const store = new Store(newProject(true)); box.initBox(store); box.setEffect('delay.repeats', .8); box.setOwn(1, 'delay', true); assert.equal(box.fxOf(1)['delay.repeats'], .8); box.setFx(1, 'delay.time', 5); box.setEffect('delay.repeats', .1);
  assert.equal(box.fxOf(1)['delay.repeats'], .8); assert.equal(store.project.effects['delay.time'], 2); assert.equal(box.hasOwn(2, 'delay'), false); assert.ok(box.isIdle(2, 'fx.delay.tone') && !box.isIdle(1, 'fx.delay.tone') && !box.isIdle(1, 'cut'));
  box.setOwn(1, 'delay', false); box.setOwn(1, 'delay', true); assert.equal(box.fxOf(1)['delay.time'], 5, 'as it was left'); box.swapInstrument(1, 'poly'); assert.ok(box.hasOwn(1, 'delay')); assert.equal(box.fxOf(1)['delay.time'], 5);
  const back = readBackup(await backup(store, () => null).arrayBuffer()); { assert.deepEqual(back.project.tracks[1].own, ['delay']); assert.deepEqual(back.project.tracks[1].fx, store.project.tracks[1].fx); assert.equal(back.project.tracks[0].own, undefined); assert.equal(Object.keys(back.project.tracks[1].fx).length, settingsOf('delay').length); }
});
