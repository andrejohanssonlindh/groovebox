import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { Listener } from '../audio/listener.js';
import { Recorder } from '../audio/recorder.js';
import { beatRuns, cutOut, partOf } from '../js/cutting.js';
import { wav } from '../js/files.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, near = (a, b, by = 40) => assert.ok(Math.abs(a - b) <= by, `${a} and ${b}`);

test('beats run through whole bars, stop where the music broke off, and count an unfinished bar as far as it got', () => {
  const line = at => ({ at, end: false }), end = at => ({ at, end: true });
  assert.deepEqual(beatRuns([line(100), line(500), line(900), end(1100), line(1500), line(1900)], 2010, 1000, 600), [[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100], [1500, 1600, 1700, 1800, 1900, 2000]]);
  assert.deepEqual(beatRuns([line(0)], 1000, 1000, 600), [[0, 100, 200, 300, 400]]); assert.deepEqual(beatRuns([], 1000, 1000, 120), []);
  const runs = [[100, 200, 300, 400, 500], [900, 1000, 1100]]; assert.deepEqual(partOf(runs, 1, 260), [300, 400]); assert.deepEqual(partOf(runs, 4, 1100), [100, 500], 'never across a break'); assert.equal(partOf(runs, 8, 0), null);
});

test('the grid lies on the bars that were heard, also after a stop, a long silence and a new start', () => {
  const e = new Engine(SR, B, ['drums']), L = new Float32Array(B), R = new Float32Array(B); let last = null; e.onevent = m => { if (m.t === 'capture') last = m; };
  const run = s => { for (let k = 0; k < s * SR; k += B) e.render(L, R, B); }, kick = P.addNote(null, 0, 0);
  e.message({ t: 'clock', bpm: 120, click: true }); e.message({ t: 'pattern', track: 0, slot: 0, pattern: kick }); e.message({ t: 'play', on: true }); run(5);
  e.message({ t: 'play', on: false }); run(9); const silent = e.recorder.written; run(3); assert.equal(e.recorder.written, silent, 'it waits');
  e.message({ t: 'pattern', track: 0, slot: 0, pattern: P.addNote(null, 8, 0) }); e.message({ t: 'play', on: true }); run(5); // nothing sounds in the first half of its bar
  e.message({ t: 'capture', bars: 0 }); const all = []; while (e.recorder.reading) all.push(...e.recorder.next());
  const runs = beatRuns(last.lines, last.length, last.rate, last.bpm); assert.equal(runs.length, 2);
  const loud = at => { let p = 0; for (let i = at; i < at + 1200; i++) p = Math.max(p, Math.abs(all[i * 2])); return p; };
  for (const [r, beat] of [[runs[0], 0], [runs[1], 2]]) for (let k = 0; k + 1 < r.length && k < 8; k++) { near(r[k + 1] - r[k], SR / 2, 50); assert.equal(loud(r[k]) > 3000, k % 4 === beat, `beat ${k}`); }
});

test('patterns that are silent do not push the older bars out of the grid', () => {
  const r = new Recorder(1000, 60), loud = new Float32Array(100).fill(.5), quiet = new Float32Array(100); r.markBar(0); for (let k = 0; k < 20; k++) r.write(loud, loud, 100); r.markBar(0); for (let k = 0; k < 20; k++) r.write(loud, loud, 100);
  for (let k = 0; k < 20000; k++) { if (k % 20 === 0) r.markBar(0); r.write(quiet, quiet, 100); } r.begin(0); const lines = r.barLines(); assert.ok(lines.length < 8); assert.equal(lines[0].at, 0); assert.ok(lines.at(-1).end);
});

test('a cut has the right length, keeps its attack, and can be mono, louder and at another rate', () => {
  const n = 44100, data = new Int16Array(n * 2); for (let i = 0; i < n; i++) { data[i * 2] = 8000 * Math.sin(2 * Math.PI * 1000 * i / n + 1.5); data[i * 2 + 1] = data[i * 2]; }
  const s = { rate: n, channels: 2, data }, a = cutOut(s, 1000, 23050); assert.equal(a.data.length, 44100); assert.equal(a.data[0], 0); assert.equal(Math.abs(a.data.at(-1)), 0); assert.equal(a.data[2000], data[4000], 'untouched in between');
  const b = cutOut(s, 0, 22050, { mono: true, rate: 48000, loud: true }); assert.equal(b.channels, 1); assert.equal(b.data.length, 24000); const peak = b.data.reduce((p, v) => Math.max(p, Math.abs(v)), 0); near(peak, .94 * 32767, 60);
  let re = 0, im = 0, all = 0; for (let i = 2400; i < 21600; i++) { const w = 2 * Math.PI * 1000 * i / 48000, v = b.data[i]; re += v * Math.cos(w); im += v * Math.sin(w); all += v * v; } assert.ok(2 * (re * re + im * im) / 19200 / all > .99999, 'a clean tone, still 1000 Hz');
});

test('listening is heard alone, stays out of the recorder, and the jam runs on and comes back', () => {
  const e = new Engine(SR, B, ['drums']), L = new Float32Array(B), R = new Float32Array(B), seen = []; e.onevent = m => { if (m.t === 'listened') seen.push(e.seq.step); };
  let p = P.addNote(null, 0, 0); for (const k of [4, 8, 12]) p = P.addNote(p, k, 0); e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); e.message({ t: 'play', on: true });
  const run = s => { let peak = 0; for (let k = 0; k < s * SR; k += B) { e.render(L, R, B); for (const v of L) peak = Math.max(peak, Math.abs(v)); } return peak; }; assert.ok(run(2) > .1);
  const flat = () => ({ rate: SR, channels: 1, data: new Int16Array(SR).fill(3276) }), was = e.seq.step, kept = e.recorder.written; e.message({ t: 'listen', sample: flat(), wait: .5 }); run(.2); assert.ok(run(.25) < .001, 'silence before it'); assert.deepEqual(seen, []);
  run(.2); near(run(.5) * 1000, 100, 2); run(.6); assert.equal(seen.length, 1); assert.ok(run(1) > .1, 'the jam is back'); assert.ok(e.seq.step > was + 12); near(e.recorder.written - kept, 2.75 * SR, 800);
  e.message({ t: 'listen', sample: flat(), loop: true }); run(3); near(run(1) * 1000, 100, 2); e.message({ t: 'listen' }); assert.ok(run(1) > .1); assert.equal(seen.length, 1, 'stopping by hand is no end'); assert.ok(!e.listener.busy);
  const x = new Listener(SR), l = new Float32Array(B), r = new Float32Array(B); x.play(flat(), true); x.render(l, r, B); x.play(flat(), true, .1); let last = l[B - 1], jump = 0; for (let k = 0; k < 4; k++) { l.fill(0); x.render(l, r, B); for (const v of l) { jump = Math.max(jump, Math.abs(v - last)); last = v; } } assert.ok(jump < .003, 'the one before fades out');
});

test('the metronome is heard but not recorded', () => {
  const e = new Engine(SR, B, ['drums']), L = new Float32Array(B), R = new Float32Array(B); let heard = 0; e.message({ t: 'clock', click: true }); e.message({ t: 'play', on: true });
  for (let k = 0; k < SR; k += B) { e.render(L, R, B); for (const v of L) heard = Math.max(heard, Math.abs(v)); } assert.ok(heard > .1); assert.ok(e.recorder.data.every(v => Math.abs(v) < 60));
});

test('a mono file says so', async () => { const v = new DataView(await wav({ slices: [new Int16Array(100)], rate: 48000, channels: 1 }).arrayBuffer()); assert.deepEqual([v.getUint16(22, true), v.getUint32(28, true), v.getUint16(32, true), v.getUint32(40, true)], [1, 96000, 2, 200]); });
