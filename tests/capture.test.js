import test from 'node:test';
import assert from 'node:assert/strict';
import { Recorder } from '../audio/recorder.js';
import { Engine } from '../audio/engine.js';
import { backup, fileName, readBackup, wav } from '../js/files.js';
import { newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';
import { makeSample } from '../js/sampling.js';
import { Store } from '../js/store.js';

const SR = 48000, B = 128, text = t => new TextEncoder().encode(t).buffer;
const drain = r => { const out = []; while (r.reading) out.push(...r.next()); return out; };

test('the recorder keeps the newest sound, in order, across its seam', () => {
  const r = new Recorder(1000, 10); let k = 0; const block = () => Float32Array.from({ length: 100 }, () => (k++ % 3000 + 1000) / 32767);
  for (let i = 0; i < 337; i++) { const b = block(); r.write(b, b, 100); }
  assert.equal(r.begin(0), 9000); const got = drain(r); assert.equal(got.length, 18000); for (let i = 0; i < 9000; i++) assert.ok(Math.abs(got[i * 2] - ((33700 - 9000 + i) % 3000 + 1000)) <= 1);
});
test('it waits through silence, so a break does not push the music out', () => { const r = new Recorder(1000, 10), loud = new Float32Array(100).fill(.5), quiet = new Float32Array(100); for (let i = 0; i < 50; i++) r.write(loud, loud, 100); for (let i = 0; i < 9000; i++) r.write(quiet, quiet, 100); assert.ok(r.written < 5000 + 2700); });
test('capturing bars gives exactly those bars, while the music plays on', () => {
  const e = new Engine(SR), L = new Float32Array(B), R = new Float32Array(B), all = [], events = []; e.onevent = m => { if (m.t !== 'step') events.push({ ...m }); };
  e.message({ t: 'clock', bpm: 120 }); e.message({ t: 'pattern', track: 0, slot: 0, pattern: P.addNote(null, 0, 0) }); e.message({ t: 'play', on: true });
  const bar = 2 * SR, run = n => { for (let k = 0; k < n; k += B) { e.render(L, R, B); all.push(...L); } }; run(bar * 3.4);
  e.message({ t: 'capture', bars: 2 }); assert.ok(Math.abs(events.at(-1).length - 2 * bar) <= 32); const got = []; while (e.recorder.reading) { got.push(...e.recorder.next()); run(B); }
  const from = all.findIndex((_, i) => i >= bar - 16 && i <= bar + 16 && [0, 5, 50, 500, 5000].every(d => Math.abs(all[i + d] * 32767 - got[d * 2]) < 1.01)); assert.ok(from >= 0, 'starts on the bar line'); assert.ok(got.length === events.at(-1).length * 2);
});

test('a scene changes all tracks and mutes on the same step', () => {
  const e = new Engine(SR, B, ['drums', 'glod']), L = new Float32Array(B), R = new Float32Array(B), seen = []; e.onevent = m => { if (m.t === 'step') seen.push([m.step, ...m.slots, m.scene]); else if (m.t === 'scene') seen.push(['scene', m.index]); };
  const until = s => { while (e.seq.step < s) e.render(L, R, B); }; e.message({ t: 'pattern', track: 1, slot: 0, pattern: P.blank(4) }); e.message({ t: 'play', on: true }); until(5);
  e.message({ t: 'scene', index: 2, picks: [3, 4], mutes: [true, false] }); assert.equal(e.seq.scene, 2); until(15); assert.deepEqual(seen.at(-1), [15, 0, 0, 2]); until(16); assert.deepEqual(seen.at(-1), [16, 3, 4, -1]); assert.ok(e.seq.tracks[0].muted && !e.seq.tracks[1].muted);
  e.message({ t: 'scene', index: 1, picks: [0, 0], mutes: [false, false] }); e.message({ t: 'scene', index: 1, picks: [0, 0], mutes: [false, false] }); until(33); assert.equal(e.seq.tracks[0].slot, 3, 'a second tap cancels');
  e.message({ t: 'scene', index: 1, picks: [0, 0], mutes: [false, false] }); e.message({ t: 'queue', track: 1, slot: 5 }); until(49); assert.deepEqual(e.seq.tracks.map(t => t.slot), [0, 5], 'a tap on one track wins');
  e.message({ t: 'clock', when: 'end' }); e.message({ t: 'jump', track: 1, slot: 0 }); const at = e.seq.step; e.message({ t: 'scene', index: 0, picks: [1, 1], mutes: [false, false] }); until(at + 70); const changed = seen.findLast(x => x[1] === 0 && x[0] !== 'scene')[0] + 1; assert.equal((changed - e.seq.tracks[1].origin) % 16, 0); assert.ok(changed >= at + 14, 'waits for the longest track');
});

test('a WAV file says what it holds', async () => { const b = new DataView(await wav({ slices: [new Int16Array(200), new Int16Array(100)], rate: SR }).arrayBuffer()); assert.equal(b.byteLength, 44 + 600); assert.equal(b.getUint32(40, true), 600); assert.equal(b.getUint32(24, true), SR); assert.match(fileName('jam', 'wav', new Date(2026, 0, 2, 3, 4, 5)), /^Hard jam 2026-01-02 03\.04\.05\.wav$/); });
test('a backup comes back exactly as it was', async () => {
  const s = new Store(); s.savePatch(1, 'Mine'); s.setMix(0, { muted: true, drive: .7 }); s.project.tracks[1].variations[5] = P.nextRepeat(P.nextChance(P.toggleAccent(P.setBars(s.project.tracks[1].variations[0], 4), 2), 3), 6);
  const sounds = new Map([['aaaaaaaa1', makeSample([Float32Array.of(0, .5, -1, .2)], SR)], ['bbbbbbbb2', makeSample([Float32Array.of(0, .5, 1), Float32Array.of(1, 0, 0)], 44100)]]);
  Object.assign(s.project.tracks[4].samples, { 0: { id: 'aaaaaaaa1', name: 'Room' }, 1: { id: 'aaaaaaaa1', name: 'Room 2' }, 7: { id: 'bbbbbbbb2', name: 'Lid' } }); s.project.tracks[4].variations[0] = P.setLength(P.addNote(null, 3, 7), 3, 7, 5);
  const file = await backup(s, id => sounds.get(id)).arrayBuffer(), read = readBackup(file); assert.deepEqual({ project: read.project, userPatches: read.userPatches }, JSON.parse(JSON.stringify({ project: s.project, userPatches: s.userPatches }))); assert.deepEqual(read.sounds, sounds);
  const cut = readBackup(file.slice(0, file.byteLength - 4)); assert.equal(cut.sounds.size, 1); assert.equal(cut.project.tracks[4].samples[7], null, 'a missing sound leaves its pad empty');
  const old = structuredClone(s.project); old.version = 3; old.tracks.length = 2; old.scenes = [{ pick: [1, 2], mutes: [true, false] }]; const back = readBackup(text(JSON.stringify({ app: 'hard', kind: 'backup', project: old, userPatches: [] }))).project; assert.deepEqual(back.scenes[0], { pick: [1, 2, 0, 0, 0], mutes: [true, false, false, false, false] }); assert.deepEqual(back.tracks[1].variations, old.tracks[1].variations);
});
test('damaged or strange files are refused or cleaned, never trusted', () => {
  for (const t of ['', '{', 'null', '[]', '{"app":"hard"}', '{"app":"hard","kind":"backup"}', '{"app":"hard","kind":"backup","project":{"version":99}}', '{"app":"hard","kind":"backup","project":{"version":1}}']) assert.equal(readBackup(text(t)), null, t);
  const p = newProject(true); Object.assign(p, { bpm: 1e9, swing: 'x', scenes: [{ pick: [99, 'a'] }, 5], effects: { 'delay.time': 77, glue: null } });
  p.tracks[0].variations[0].steps[0].notes = [{ n: 99 }, { n: 0, c: 'no', r: 1e6 }, null]; p.tracks[0].variations[1] = { bars: 1e9, steps: 'x' }; p.tracks[1].patch.cut = '<img>'; p.tracks[1].patch.mode = 3.4; p.tracks[1].variations[0].motion = { __proto__: [1], constructor: [1], cut: [5] }; p.tracks[1].patchName = { a: 1 };
  const { project } = readBackup(text(JSON.stringify({ app: 'hard', kind: 'backup', project: p, userPatches: [{ type: 'constructor' }, 3] })));
  assert.equal(project.bpm, 220); assert.deepEqual(project.tracks[0].variations[0].steps[0].notes, [{ n: 0, a: 0, c: 1, r: 4 }]); assert.equal(project.tracks[0].variations[1].steps.length, 16); assert.ok(Number.isFinite(project.tracks[1].patch.cut)); assert.equal(project.tracks[1].patch.mode, 3); assert.deepEqual(Object.keys(project.tracks[1].variations[0].motion), ['cut']); assert.equal(project.effects['delay.time'], 5); assert.deepEqual(project.scenes[0].pick, [7, 0, 0, 0, 0]);
});
