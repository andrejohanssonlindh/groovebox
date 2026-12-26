import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from '../audio/engine.js';
import { waveAt } from '../audio/lfo.js';
import { drawn, FIRST, read, SIZE, SOURCES, tablesOf, Tryout, Waves, WAYS } from '../audio/waves.js';
import { isWave } from '../js/controls.js';
import { backup, readBackup } from '../js/files.js';
import { newProject } from '../js/patches.js';
import { Store } from '../js/store.js';
import { cleanWave, eachWave, layer } from '../js/waves.js';

const SR = 48000, wave = (...layers) => ({ id: 5000, name: 'Test', layers, fold: 0, steps: 0, smooth: 0 }), SAW = wave(layer(2, 0, 1));
const known = w => { const all = new Waves(); all.put(5000, tablesOf(w)); return all; }, rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
/* How strong one frequency is */
const tone = (a, hz) => { let c = 0, s = 0; for (let i = 0; i < a.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / a.length), p = 2 * Math.PI * hz * i / SR; c += a[i] * w * Math.cos(p); s += a[i] * w * Math.sin(p); } return Math.hypot(c, s) * 4 / a.length; };
function play(type, patch, seconds, before = () => {}, note = 57) {
  const e = new Engine(SR, 128, [type]), l = new Float32Array(128), r = new Float32Array(128), out = []; before(e); e.message({ t: 'patch', track: 0, values: patch }); e.message({ t: 'on', track: 0, note });
  for (let i = 0; i < seconds * SR; i += 128) { e.render(l, r, 128); out.push(...l); } return out;
}

test('every source and way of putting together gives a wave between -1 and 1 that reaches one of them, and closes on itself', () => {
  for (let src = 0; src < SOURCES.length; src++) for (let op = 0; op < WAYS.length; op++) for (const [fold, steps, smooth] of [[0, 0, 0], [.6, 0, 0], [0, .7, 0], [1, 1, 1]]) {
    const w = { ...wave(layer(0, 0, 1), layer(src, op, .6, 3, .2)), fold, steps, smooth }, d = drawn(w), t = tablesOf(w); assert.ok(Math.abs(Math.max(...d.map(Math.abs)) - 1) < 1e-9);
    assert.ok(t.every(x => Number.isFinite(x) && Math.abs(x) <= 1.6)); for (let k = 0; k < t.length; k += SIZE + 1) assert.equal(t[k], t[k + SIZE]);
  }
});
test('a wave less itself is silent, and does not break anything', () => { const t = tablesOf(wave(layer(2, 0, 1), layer(2, 1, 1))); assert.ok(t.every(x => x === 0)); });
test('subtracting a saw half a turn away from a saw is a square', () => { const d = drawn(wave(layer(2, 0, 1), layer(2, 1, 1, 1, .5))); assert.ok(Math.abs(Math.abs(d[300]) - 1) < 1e-6 && Math.abs(d[300] - d[900]) < 1e-6 && Math.abs(d[300] + d[1500]) < 1e-6); });
test('no table has a harmonic that would pass the top of the range', () => {
  const all = known(SAW); for (const hz of [30, 110, 440, 1760, 5000]) { const inc = hz / SR, t = all.pick(5000, inc), out = Array.from({ length: 9600 }, (_, i) => read(t, i * inc % 1)), top = Math.floor(.5 / inc); assert.ok(tone(out, hz) > .4); for (const x of [1.5, 2.5, top + .5]) if (x * hz < SR / 2) assert.ok(tone(out, hz * x) < .004, `${hz} Hz, ${x}`); }
});
test('Glöd, Kör and Plåt play a designed wave as loud as one of their own, in tune; a wave that is gone gives the first one', () => {
  for (const [type, set] of [['glod', { o1wav: 5000, o2wav: 5000, o3wav: 5000 }], ['poly', { w1: 5000, w2: 5000 }], ['fold', { wav: 5000 }]]) {
    const put = e => e.message({ t: 'wave', id: 5000, tables: tablesOf(SAW) }), zero = Object.fromEntries(Object.keys(set).map(k => [k, 0]));
    const mine = play(type, set, 1, put), plain = play(type, zero, 1), gone = play(type, set, 1); assert.deepEqual(gone, plain, type);
    const by = rms(mine) / rms(plain); assert.ok(by > .5 && by < 2, `${type} ${by}`); assert.notDeepEqual(mine, plain); assert.ok(tone(mine.slice(4800, 43200), 220) > .02, type);
  }
});
test('jams without designed waves sound as before even when some are known', () => { for (const type of ['glod', 'poly', 'fold']) assert.deepEqual(play(type, {}, .3, e => e.message({ t: 'wave', id: 5000, tables: tablesOf(SAW) })), play(type, {}, .3)); });
test('an LFO follows a designed wave, and one that is gone is a sine', () => {
  const t = known(SAW).slow(5000); for (const x of [.1, .3, .6, .9]) assert.ok(Math.abs(waveAt(5000, x, 0, t) - (x < .5 ? 2 * x : 2 * x - 2)) < .01); assert.equal(waveAt(5000, .1), waveAt(0, .1));
  const e = new Engine(SR, 128, ['glod']), l = new Float32Array(128), r = new Float32Array(128), seen = []; e.message({ t: 'wave', id: 5000, tables: tablesOf(wave(layer(3, 0, 1))) }); e.message({ t: 'set', track: 0, name: 'cut', value: .5 }); e.message({ t: 'lfos', track: 0, list: [{ to: 'cut', shape: 5000, rate: .6, depth: .7, sync: false, again: false, low: 0, high: 1 }] });
  for (let i = 0; i < 1500; i++) { e.render(l, r, 128); seen.push(e.tracks[0].lfos.get('cut').value); } assert.ok(seen.filter(v => Math.abs(Math.abs(v - .5) - .245) < .01).length > seen.length * .85, 'a square stays at its ends');
});
test('the tryout starts, changes its wave and stops without clicks', () => {
  const t = new Tryout(SR), l = new Float32Array(SR), r = new Float32Array(SR); t.set(tablesOf(wave(layer(0, 0, 1)))); t.play(57);
  for (let i = 0; i < SR; i += 16) { if (i === 16000) t.set(tablesOf(wave(layer(0, 0, 1, 1, .5)))); if (i === 32000) t.stop(); t.render(l, r, i, 16); }
  let jump = 0; for (let i = 1; i < SR; i++) jump = Math.max(jump, Math.abs(l[i] - l[i - 1])); assert.ok(jump < .012, `${jump}`); assert.ok(rms(l.slice(8000, 15000)) > .1); assert.ok(l.slice(-4000).every(x => Math.abs(x) < 3e-3));
});
test('a backup brings the waves along, keeps where they are used and drops what makes no sense', async () => {
  const p = newProject(true), g = p.tracks[1], w = { ...SAW, name: 'Mine' }; g.patch.o1wav = 5000; g.patch.o2wav = 7777; g.lfos = [{ to: 'cut', shape: 5000, rate: .5, depth: .5, sync: true, again: false }]; g.variations[0].steps[0].k = { o3wav: 5000 }; p.tracks[2].patch.wav = 5000;
  const store = new Store(p, [], [w, { id: 6000, name: 'Broken', layers: 'x' }]), got = readBackup(await backup(store, () => null).arrayBuffer()), t = got.project.tracks[1];
  assert.deepEqual(got.waves, [w]); assert.deepEqual([t.patch.o1wav, t.patch.o2wav, t.lfos[0].shape, t.variations[0].steps[0].k.o3wav, got.project.tracks[2].patch.wav], [5000, 0, 5000, 5000, 5000]);
  let uses = 0; eachWave(got.project, isWave, () => uses++); assert.equal(uses, 4);
  const odd = cleanWave({ id: 3, name: 5, layers: [{ src: 99, op: -2, much: NaN, times: 1e9, shift: 'a' }, null] }); assert.deepEqual(odd, { id: null, name: '5', layers: [{ src: SOURCES.length - 1, op: 0, much: .5, times: 16, shift: 0 }], fold: 0, steps: 0, smooth: 0 }); assert.equal(cleanWave({ layers: [] }), null); assert.ok(FIRST === 1000);
});
test('saving and removing a wave can be undone', () => { const s = new Store(newProject(), [], []); s.change('Wave', [{ kind: 'waves', value: [SAW] }]); s.change('Remove', [{ kind: 'waves', value: [] }]); s.undo(); assert.deepEqual(s.waves, [SAW]); s.undo(); assert.deepEqual(s.waves, []); });
