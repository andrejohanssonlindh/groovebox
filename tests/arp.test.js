import test from 'node:test';
import assert from 'node:assert/strict';
import { ARP_SPEEDS, ARPS } from '../audio/arp.js';
import { Engine } from '../audio/engine.js';
import { noteFor } from '../audio/instruments/sampler.js';
import { mostOf, voicesOf } from '../js/controls.js';
import { backup, readBackup } from '../js/files.js';
import { ARP_NAMES, ARP_TIMES } from '../js/harmony.js';
import { makeTrack, newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), STEP = SR * 15 / 120;
const AM = [57, 60, 64];
/* One track that writes down what its instrument is told, with the time in steps */
function rig(type = 'poly', arp = {}) {
  const e = new Engine(SR, B, [type]), log = []; let frame = 0;
  e.tracks[0].instrument = { noteOn: (n, a) => log.push({ at: (frame + e.offset) / STEP, on: n, a }), noteOff: n => log.push({ at: (frame + e.offset) / STEP, off: n }), set() {}, allNotesOff() { log.push({ all: true }); }, render(o) { o.fill(0); } };
  const run = steps => { for (const end = frame + steps * STEP; frame < end; frame += B) e.render(L, R, B); }, send = m => e.message({ track: 0, ...m });
  const set = more => send({ t: 'arp', on: true, way: 'up', speed: 2, octaves: 1, ...arp, ...more }), hold = (notes, t = 'on') => { for (const note of notes) send({ t, note }); };
  e.message({ t: 'clock', bpm: 120, swing: 0 }); set({}); return { e, log, run, send, set, hold, ons: () => log.filter(x => x.on !== undefined), notes: () => log.filter(x => x.on !== undefined).map(x => x.on), play: on => e.message({ t: 'play', on }) };
}
const chordAt = (step, notes, length = 1, p = null) => P.setSpan(P.setChord(p, step, notes), step, length);
/* Whatever started has ended */
const silent = log => { const open = new Set(); for (const x of log) if (x.all) open.clear(); else if (x.on !== undefined) open.add(x.on); else open.delete(x.off); return open.size === 0; };

test('the names on screen belong to what the engine knows', () => { assert.deepEqual(Object.keys(ARP_NAMES), ARPS); assert.equal(ARP_TIMES.length, ARP_SPEEDS.length); });
for (const [way, want] of Object.entries({
  up: [57, 60, 64, 69, 72, 76, 57], down: [76, 72, 69, 64, 60, 57, 76], both: [57, 60, 64, 69, 72, 76, 72, 69, 64, 60, 57, 60], bass: [57, 60, 57, 64, 57, 69, 57, 72, 57, 76, 57, 60], outside: [57, 76, 60, 72, 64, 69, 57], played: [64, 57, 60, 76, 69, 72, 64]
})) test(`way: ${way}`, () => { const r = rig('poly', { way, octaves: 2 }); r.hold([64, 57, 60]); r.run(13); assert.deepEqual(r.notes().slice(0, want.length), want); });
test('way: random stays among the notes and never repeats one at once', () => { const r = rig('poly', { way: 'random' }); r.hold(AM); r.run(200); const n = r.notes(); assert.ok(n.length >= 199); assert.ok(n.every((x, k) => AM.includes(x) && x !== n[k - 1])); assert.equal(new Set(n).size, 3); });
test('way: all at once plays the chord, an octave higher each time', () => { const r = rig('poly', { way: 'chord', octaves: 2 }); r.hold(AM); r.run(2.9); assert.deepEqual(r.notes(), [...AM, ...AM.map(n => n + 12), ...AM]); });

test('every speed is on the beat, runs on over the bar line and ends its notes', () => {
  ARP_SPEEDS.forEach((s, speed) => {
    const r = rig('poly', { speed }); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: chordAt(0, AM, 32, P.blank(2)) }); r.play(true); r.run(31.45);
    const want = []; for (let k = 0; k * s < 31.4; k++) want.push(k * s); const got = r.ons().map(x => x.at);
    assert.equal(got.length, want.length, ARP_TIMES[speed]); got.forEach((at, k) => assert.ok(Math.abs(at - want[k]) < .006, `${ARP_TIMES[speed]}: ${at} for ${want[k]}`)); r.play(false); assert.ok(silent(r.log));
  });
});
test('a note every three steps: the last one in the bar is as long as the others', () => {
  const lengths = r => { const on = new Map(), out = []; for (const x of r.log) if (x.on !== undefined) on.set(x.on, x.at); else if (on.has(x.off)) { out.push(x.at - on.get(x.off)); on.delete(x.off); } return out; }, seq = (p, steps, more) => { const r = rig('poly', { speed: 5, ...more }); r.e.seq.tracks[0].gate = .95; r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); r.play(true); r.run(steps); return r; };
  for (const p of [chordAt(0, AM, 16), chordAt(0, AM, 32, P.blank(2)), Array.from({ length: 16 }, (_, k) => k).reduce((q, k) => P.setChord(q, k, AM), P.blank())]) { // held, over two bars, and written in every step
    const r = seq(p, 95); r.ons().forEach((x, k) => assert.ok(Math.abs(x.at - k * 3) < .01, `${x.at}`)); assert.equal(r.ons().length, 32); for (const l of lengths(r)) assert.ok(Math.abs(l - 2.85) < .02, `${l} long`);
  }
  const late = seq(chordAt(2, AM, 10), 12); assert.deepEqual(late.ons().map(x => Math.round(x.at)), [2, 5, 8, 11], 'counted from where the chord begins');
  let p = chordAt(0, AM, 16, P.blank(2)); p = chordAt(16, [55, 59, 62], 16, p); assert.deepEqual(seq(p, 23).ons().map(x => [Math.round(x.at), x.on]).slice(5), [[15, 64], [16, 55], [19, 59], [22, 62]], 'another chord comes in on its step');
});
test('steps three apart: each is heard, also the first one of every round', () => {
  let p = P.blank(); for (let k = 0; k < 16; k += 3) p = P.setChord(p, k, AM); for (const speed of [4, 5, 6]) { const r = rig('poly', { speed }); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); r.play(true); r.run(47.5); const at = r.ons().map(x => Math.round(x.at)); for (let k = 0; k < 48; k++) if (k % 16 % 3 === 0 && (k % 16 === 0 || speed === 5)) assert.ok(at.includes(k), `${ARP_TIMES[speed]}: step ${k} in ${at}`); }
});
test('three steps apart by hand, on the nearest step, and changing the speed or pressing play under it', () => {
  for (const [when, want] of [[4.3, [4.3, 7, 10]], [4.8, [4.8, 8, 11]]]) { const r = rig('poly', { speed: 5 }); r.play(true); r.run(when); r.hold(AM); r.run(7); r.ons().slice(0, 3).forEach((x, k) => assert.ok(Math.abs(x.at - want[k]) < .08, `${x.at} for ${want[k]}`)); }
  const r = rig(); r.play(true); r.hold(AM); r.run(17.5); r.log.length = 0; r.set({ speed: 5 }); r.run(8); assert.deepEqual(r.ons().map(x => Math.round(x.at)), [19, 22, 25]);
  const s = rig('poly', { speed: 5 }); s.run(1.3); s.hold(AM); s.run(4.4); const from = s.ons().length; s.play(true); s.run(7); s.ons().slice(from).forEach((x, k) => assert.ok(Math.abs(x.at - s.ons()[from].at - k * 3) < .02)); assert.equal(s.ons().length - from, 3);
});
test('steps swing and thirds stay even', () => {
  const at = speed => { const r = rig('poly', { speed }); r.e.message({ t: 'clock', swing: 1 }); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: chordAt(0, AM, 16) }); r.play(true); r.run(8.3); return r.ons().map(x => x.at); };
  assert.ok(Math.abs(at(2)[1] - 1.34) < .01); at(3).forEach((x, k) => assert.ok(Math.abs(x - k * 4 / 3) < .01, `${x}`));
});
test('standing still, it plays from the moment of the touch', () => { const r = rig(); r.run(3.37); r.hold(AM); r.run(4); const at = r.ons().map(x => x.at); assert.ok(at[0] - 3.37 < .07, 'within 8 ms'); at.forEach((x, k) => assert.ok(Math.abs(x - at[0] - k) < .01)); r.hold(AM, 'off'); r.run(2); const n = r.ons().length; r.run(5); assert.equal(r.ons().length, n); assert.ok(silent(r.log)); });
test('by hand it is heard at once, then falls in with the beat; a little early stands for the beat', () => {
  for (const [when, want] of [[4.3, [4.3, 5, 6]], [4.8, [4.8, 6, 7]]]) { const r = rig(); r.play(true); r.run(when); r.hold(AM); r.run(2.5); r.ons().slice(0, 3).forEach((x, k) => assert.ok(Math.abs(x.at - want[k]) < .08, `${x.at} for ${want[k]}`)); }
});
test('notes let go sooner than it could begin are still heard', () => { const r = rig(); r.hold(AM); r.hold(AM, 'off'); r.run(3); assert.deepEqual(r.notes(), [57]); assert.ok(silent(r.log)); });
test('the same chord in step after step is gone through; another one starts over', () => {
  const r = rig(); let p = P.blank(); for (let k = 0; k < 6; k++) p = P.setChord(p, k, AM); p = P.setChord(p, 6, [55, 59, 62]); p = P.setChord(p, 7, [55, 59, 62]); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); r.play(true); r.run(12); assert.deepEqual(r.notes(), [...AM, ...AM, 55, 59]); assert.ok(silent(r.log));
  const slow = rig('poly', { speed: 4 }); slow.e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); slow.play(true); slow.run(5.9); assert.deepEqual(slow.notes(), AM, 'and keeps its speed');
});
test('switched on and off under a held chord, by hand or from a step', () => {
  for (const hand of [true, false]) {
    const r = rig('poly', { on: false }); if (!hand) r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: chordAt(0, AM, 16) }); r.play(true); if (hand) r.hold(AM); r.run(2); assert.deepEqual(r.notes(), AM, 'whole'); r.log.length = 0;
    r.set({ on: true }); assert.deepEqual(r.log.map(x => x.off), AM); r.run(3); assert.ok(r.notes().length >= 3); r.log.length = 0; r.set({ on: false }); assert.deepEqual(r.notes(), AM, 'whole again'); r.log.length = 0; r.set({ on: false, speed: 1 }); assert.equal(r.log.length, 0);
    if (hand) { r.hold(AM, 'off'); assert.deepEqual(r.log.map(x => x.off), AM); } else { r.play(false); assert.ok(r.log.some(x => x.all)); }
  }
});
test('what is recorded is the chord that is held', () => {
  const r = rig(), rec = []; r.e.onevent = m => { if (m.t === 'recorded') rec.push([m.kind, m.note, m.length]); }; r.e.message({ t: 'clock', recording: true }); r.play(true); r.run(4.1); r.hold(AM); r.run(6); r.hold(AM, 'off'); assert.deepEqual(rec, [...AM.map(n => ['note', n, 0]), ...AM.map(n => ['length', n, 6])]);
});
test('a muted track falls silent, and stopping ends everything', () => { const r = rig(); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: chordAt(0, AM, 16) }); r.play(true); r.run(4); r.send({ t: 'mute', on: true }); r.run(2); assert.ok(silent(r.log)); const n = r.ons().length; r.run(20); assert.equal(r.ons().length, n); r.send({ t: 'mute', on: false }); r.run(20); assert.ok(r.ons().length > n); r.play(false); r.run(4); assert.ok(silent(r.log)); });
test('on a sampler it is for one pad, and goes no higher than the pad does', () => {
  const r = rig('sampler', { pad: 2, octaves: 4 }); r.hold([noteFor(2, 0), noteFor(2, 7), noteFor(5, 0)]); r.run(8); const other = r.ons().filter(x => x.on % 12 === 5); assert.equal(other.length, 1, 'the other pad is struck once');
  assert.deepEqual(r.notes().filter(n => n % 12 === 2).slice(0, 8), [0, 7, 12, 19, 24, 31, 36, 0].map(s => noteFor(2, s)));
});
test('notes from the arp go out to other gear', () => { const r = rig(); r.send({ t: 'route', channel: 1, way: 'standard', here: true, port: 0 }); r.hold(AM); const out = []; for (let k = 0; k < 200; k++) { r.run(B / STEP); for (let j = 0; j < r.e.midi.count; j++) out.push([...r.e.midi.bytes.subarray(j * 3, j * 3 + 2)]); r.e.midi.count = 0; } assert.deepEqual(out.filter(m => m[0] === 0x90).slice(0, 4).map(m => m[1]), [...AM, 57]); });
test('with the arp there is a chord on every synth, and room for it in a step', () => { const t = makeTrack('fold'); assert.deepEqual([voicesOf(t), mostOf(t)], [1, 1]); t.arp = { on: true }; assert.deepEqual([voicesOf(t), mostOf(t)], [4, 4]); assert.equal(mostOf({ ...makeTrack('sampler'), arp: { on: true } }), 8); assert.equal(voicesOf({ ...makeTrack('drums'), arp: { on: true } }), 1); });
test('a backup keeps the arp, and a strange one is put right', async () => {
  const project = newProject(true), T = project.tracks; T[0].arp = { on: true }; T[1].arp = { on: true, way: 'bass', speed: 5, octaves: 3 }; T[3].arp = { on: 1, way: 'sideways', speed: 99, octaves: -4, more: 1 }; T[4].arp = { on: true, way: 'up', speed: 0, octaves: 1, pad: 40 };
  const got = readBackup(await backup({ project, userPatches: [], waves: [] }, () => null).arrayBuffer()).project.tracks.map(t => t.arp);
  assert.deepEqual(got, [undefined, { on: true, way: 'bass', speed: 5, octaves: 3 }, undefined, { on: true, way: 'up', speed: 7, octaves: 1 }, { on: true, way: 'up', speed: 0, octaves: 1, pad: 11 }]);
});
