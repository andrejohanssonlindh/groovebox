import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { voicesOf } from '../js/controls.js';
import { backup, readBackup } from '../js/files.js';
import { CHORDS, chordName, chordOn } from '../js/harmony.js';
import { FACTORY, makeTrack, newProject } from '../js/patches.js';
import { upgrade } from '../js/upgrade.js';

const SR = 48000;
test('with three voices or two, a chord keeps its root and its colour', () => {
  assert.deepEqual(chordOn(57, 'seventh', 9, 'minor', 3), [57, 60, 67]); assert.deepEqual(chordOn(57, 'ninth', 9, 'minor', 3), [57, 60, 71]); assert.deepEqual(chordOn(57, 'triad', 9, 'minor', 3), [57, 60, 64]); assert.deepEqual(chordOn(57, 'triad', 9, 'minor', 2), [57, 60]);
  for (const kind in CHORDS) for (const v of [1, 2, 3, 4]) { const c = chordOn(57, kind, 9, 'minor', v); assert.equal(c[0], 57); assert.equal(c.length, Math.min(v, CHORDS[kind].steps.length)); }
  assert.equal(chordName([57, 60, 67]), 'Am7'); assert.equal(chordName([57, 60, 71]), 'Amadd9'); assert.equal(chordName([55, 59, 69]), 'Gadd9');
});
test('how many voices there are follows the sound', () => {
  const t = (type, patch) => { const x = makeTrack(type); return voicesOf({ ...x, patch: { ...x.patch, ...patch } }); };
  assert.deepEqual([t('poly'), t('sampler'), t('veck'), t('veck', { one: 1 }), t('fold'), t('drums')], [4, 4, 4, 1, 1, 1]);
  const on = { o1on: 1, o2on: 1, o3on: 1 }; assert.deepEqual([0, 1, 2, 3, 4, 5].map(mode => t('glod', { ...on, mode })), [3, 1, 1, 1, 1, 3]); assert.equal(t('glod', { ...on, mode: 0, o2on: 0 }), 2); assert.equal(t('glod', { o1on: 0, o2on: 0, o3on: 0, mode: 0 }), 3);
  for (const { name, values } of FACTORY.veck) assert.equal(t('veck', values), values.one ? 1 : 4, name);
});
test('older jams play as they did: Kör has the chord of the jam, the others notes', () => {
  const old = newProject(true); old.chord = 'ninth'; old.tracks.push(makeTrack('veck', 5)); for (const t of old.tracks) delete t.chord;
  const { project } = upgrade({ project: structuredClone(old) }); assert.deepEqual(project.tracks.map(t => t.chord), [undefined, 'single', undefined, 'ninth', 'single', 'single']); assert.ok(!('chord' in project)); assert.deepEqual(upgrade({ project }).project, project);
  assert.deepEqual(project.tracks.map(({ chord, ...t }) => t), old.tracks, 'and nothing else changed');
});
test('a backup keeps what one finger plays, and a strange one is put right', () => {
  const project = newProject(true); project.tracks[1].chord = 'sus'; project.tracks[3].chord = 'toString';
  const file = backup({ project, userPatches: [], waves: [] }, () => null); return Promise.resolve(file.arrayBuffer()).then(b => assert.deepEqual(readBackup(b).project.tracks.map(t => t.chord), [undefined, 'sus', undefined, 'triad', 'single']));
});
test('a chord sounds whole on Glöd and Veck, and lets go', () => {
  const power = (x, note) => { const hz = 440 * 2 ** ((note - 69) / 12); let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / x.length), p = 2 * Math.PI * hz * i / SR; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } return Math.hypot(a, b) / x.length * 4; };
  for (const [type, set] of [['glod', { mode: 0, o1on: 1, o2on: 1, o3on: 1, o1oct: 2, o2oct: 2, o3oct: 2, o1tun: 0, o2tun: 0, o3tun: 0, cut: .9, sus: 1, age: 0, depth: 0 }], ['veck', { fold: 0, again: 0, beat: 0, sus: 1, age: 0, cont: 0, lfold: 0 }]]) {
    const track = makeTrack(type), patch = { ...track.patch, ...set }, e = new Engine(SR, 128, [type]), l = new Float32Array(128), r = new Float32Array(128); e.message({ t: 'patch', track: 0, values: patch }); e.message({ t: 'set', track: 0, name: 'age', value: 0 });
    const chord = chordOn(57, 'triad', 9, 'minor', voicesOf({ type, patch })); for (const note of chord) e.message({ t: 'on', track: 0, note, accent: 0 });
    const run = s => { const out = new Float32Array(Math.ceil(s * SR / 128) * 128); for (let i = 0; i < out.length; i += 128) { e.render(l, r, 128); out.set(l, i); } return out; }; const x = run(1).subarray(SR / 5), away = Math.max(power(x, 58.5), power(x, 62));
    for (const note of chord) assert.ok(power(x, note) > .01 && power(x, note) > away * 4, `${type} ${note}: ${power(x, note)} beside ${away}`);
    for (const note of chord) e.message({ t: 'off', track: 0, note }); run(8); assert.ok(run(.1).every(v => Math.abs(v) < .001), type);
  }
});
