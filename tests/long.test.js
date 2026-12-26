/* Variations of up to 16 bars, and notes that last longer than a bar or go over the end */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { backup, readBackup } from '../js/files.js';
import { makeTrack, newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), STEP = SR * 15 / 120;
/* Plays a pattern on one track and lists its notes, in steps */
function play(type, pattern, steps) {
  const e = new Engine(SR), log = []; let frame = 0; e.message({ t: 'tracks', rev: 1, list: [{ id: 'x', type }] });
  const note = (what, n) => log.push([what, n, Math.round(frame / STEP * 10) / 10]);
  Object.assign(e.tracks[0].instrument, { noteOn: n => note('on', n), noteOff: n => note('off', n), render: o => o.fill(0) });
  e.message({ t: 'clock', bpm: 120, swing: 0 }); e.message({ t: 'pattern', track: 0, slot: 0, pattern }); e.message({ t: 'play', on: true });
  for (; frame < steps * STEP; frame += B) e.render(L, R, B);
  return { ons: log.filter(x => x[0] === 'on').map(x => [x[1], Math.round(x[2])]), offs: log.filter(x => x[0] === 'off').map(x => x[2]) };
}

for (const bars of P.BARS) test(`${bars} bars play to the end and start over`, () => {
  const last = bars * 16 - 1, p = P.addNote(P.addNote(P.blank(bars), 0, 50), last, 60), { ons } = play('glod', p, bars * 16 + 2);
  assert.deepEqual(ons, [[50, 0], [60, last], [50, last + 1]]);
});
test('a note of 40 steps sounds once, for 40 steps', () => {
  const { ons, offs } = play('glod', P.setSpan(P.addNote(P.blank(4), 10, 50), 10, 40), 63); assert.deepEqual(ons, [[50, 10]]); assert.equal(offs.length, 1); assert.ok(offs[0] > 49 && offs[0] < 50, String(offs));
});
test('a note goes on over the end of the variation without being struck again', () => {
  const p = P.setSpan(P.addNote(null, 12, 50), 12, 8); assert.equal(p.steps.length, 16); assert.equal(P.spanAt(p, 12), 8); assert.ok(p.steps[3].tie && !p.steps[4].tie);
  assert.deepEqual(play('glod', p, 40).ons.filter(x => x[1] > 0), [[50, 12], [50, 28]]);
  const q = P.setSpan(p, 12, 2); assert.equal(P.spanAt(q, 12), 2); assert.ok(q.steps.slice(0, 12).every(s => !s.tie && !s.notes.length), 'nothing is left at the start');
  assert.deepEqual(P.setChord(p, 12, [57]).steps[2].notes.map(x => x.n), [57], 'a new note takes all of it along'); assert.ok(P.isEmpty(P.setChord(p, 12, [])));
  assert.equal(P.lockAt(P.setLock(p, 12, 'cut', .3), 2, 'cut'), .3, 'and so do its knobs'); assert.equal(P.spanAt(P.setSpan(p, 12, 99), 12), 16, 'a full lap at most');
});
test('a note that is longer than the variation makes it longer, without copies of itself', () => {
  const p = P.addNote(P.addNote(null, 4, 50), 2, 57), q = P.setSpan(P.makeRoom(p, 4, 32, P.removeNote), 4, 32); assert.equal(q.bars, 2); assert.equal(P.spanAt(q, 4), 32);
  const pad = P.addNote(P.addNote(null, 4, 0), 4, 1), r = P.setLength(P.makeRoom(pad, 4, 48, (x, at) => P.removeNote(x, at, 0)), 4, 0, 48); assert.equal(r.bars, 3);
  assert.deepEqual(r.steps.flatMap((s, i) => s.notes.map(x => [i, x.n, x.l || 1])), [[4, 0, 48], [4, 1, 1], [20, 1, 1], [36, 1, 1]], 'the other pad repeats');
  assert.equal(P.makeRoom(p, 4, 16), p); assert.equal(P.setSpan(P.makeRoom(p, 4, 256, P.removeNote), 4, 256).bars, 16);
  const { ons, offs } = play('sampler', r, 60); assert.deepEqual(ons.filter(x => x[0] === 0), [[0, 4], [0, 52]], 'once a lap'); assert.ok(offs.some(x => x > 51 && x < 52.1), String(offs));
});
test('names of steps and lengths', () => { assert.deepEqual([0, 15, 16, 47].map(P.stepName), ['Step 1', 'Step 16', 'Bar 2, step 1', 'Bar 3, step 16']); assert.deepEqual([3, 16, 24, 32].map(P.lengthName), ['3 long', '1 bar', '24 long', '2 bars']); });
test('a backup keeps long variations and notes', async () => {
  const project = { ...newProject(), tracks: [makeTrack('glod', 0), makeTrack('sampler', 1)] }; project.scenes = project.scenes.map(() => null);
  project.tracks[0].variations[0] = P.setMotion(P.setSpan(P.addNote(P.blank(12), 100, 50), 100, 90), 'cut', 191, .5); project.tracks[1].variations[0] = P.setLength(P.addNote(P.blank(16), 200, 3), 200, 3, 256);
  const back = readBackup(await backup({ project, userPatches: [], waves: [] }, () => null).arrayBuffer()).project; for (const k of [0, 1]) assert.deepEqual(back.tracks[k].variations[0], project.tracks[k].variations[0]);
});
