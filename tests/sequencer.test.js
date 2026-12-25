import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { Drums, SOUNDS } from '../audio/instruments/drums.js';
import { newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B);
const STEP = SR * 15 / 120; // sixteenths at 120 bpm
const pattern = (n, at = [0, 4, 8, 12], bars = 1) => at.reduce((p, s) => P.addNote(p, s, n), P.blank(bars));

/* An engine with its instruments replaced by a list of what they were told, and when */
function rig() {
  const e = new Engine(SR), log = [], steps = [], rec = []; let frame = 0;
  e.tracks.forEach((t, i) => { t.instrument = { noteOn: (n, a) => log.push({ at: frame + e.seqFrame, i, on: n, a }), noteOff: n => log.push({ at: frame + e.seqFrame, i, off: n }), set() {}, allNotesOff() {}, render(o) { o.fill(0); } }; });
  const advance = e.seq.advance.bind(e.seq); e.seqFrame = 0; e.seq.advance = n => { advance(n); e.seqFrame += n; };
  e.onevent = m => { if (m.t === 'step') steps.push({ step: m.step, slots: [...m.slots], queued: [...m.queued], steps: [...m.steps] }); else rec.push({ ...m }); };
  const run = samples => { for (let k = 0; k < samples; k += B) { e.seqFrame = 0; e.render(L, R, B); frame += B; } };
  const until = step => { while (e.seq.step < step) run(B); };
  e.message({ t: 'clock', bpm: 120, swing: 0, when: 'bar' });
  return { e, log, steps, rec, run, until, ons: i => log.filter(x => x.i === i && x.on !== undefined) };
}

test('steps land on time, with no drift over 100 bars', () => {
  const r = rig(); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: pattern(0) }); r.e.message({ t: 'play', on: true }); r.run(1600 * STEP);
  r.ons(0).forEach((x, k) => assert.ok(Math.abs(x.at - k * 4 * STEP) <= 16, `hit ${k} at ${x.at}`)); assert.ok(r.ons(0).length >= 400);
});
test('swing delays every other step and keeps the bar length', () => {
  const r = rig(); r.e.message({ t: 'clock', swing: 1 }); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: pattern(0, [0, 1, 2]) }); r.e.message({ t: 'play', on: true }); r.run(17 * STEP);
  const [a, b, c, d] = r.ons(0).map(x => x.at); assert.ok(Math.abs(b - a - STEP * 1.34) < 20); assert.ok(Math.abs(c - 2 * STEP) < 20); assert.ok(Math.abs(d - 16 * STEP) < 20);
});
for (const [when, at] of [['now', 6], ['beat', 8], ['bar', 16], ['end', 32]]) test(`switching: ${when}`, () => {
  const r = rig(), every = Array.from({ length: 16 }, (_, i) => i);
  r.e.message({ t: 'clock', when }); r.e.message({ t: 'pattern', track: 1, slot: 0, pattern: P.setBars(pattern(40, every), 2) }); r.e.message({ t: 'pattern', track: 1, slot: 2, pattern: pattern(60, every) });
  r.e.message({ t: 'play', on: true }); r.until(5); r.e.message({ t: 'queue', track: 1, slot: 2 }); r.until(34);
  const first = r.ons(1).findIndex(x => x.on === 60); assert.equal(first, at);
  const s = r.steps.find(x => x.step === at); assert.equal(s.slots[1], 2); assert.equal(s.steps[1], at % 16, 'keeps its place in the bar'); assert.equal(s.slots[0], 0, 'the other track stays');
});
test('a second tap cancels a queued variation', () => { const r = rig(); r.e.message({ t: 'play', on: true }); r.until(3); r.e.message({ t: 'queue', track: 0, slot: 3 }); assert.equal(r.steps.at(-1).queued[0], 3); r.e.message({ t: 'queue', track: 0, slot: 3 }); r.until(20); assert.equal(r.steps.at(-1).slots[0], 0); });
test('borrowing returns to where the first variation would have been', () => {
  const r = rig(); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: P.blank(4) }); r.e.message({ t: 'play', on: true }); r.until(20); r.e.message({ t: 'borrow', track: 0, slot: 1 }); r.until(40);
  assert.equal(r.steps.at(-1).slots[0], 1); r.e.message({ t: 'giveback', track: 0 }); r.until(45); assert.equal(r.steps.at(-1).slots[0], 0); assert.equal(r.steps.at(-1).steps[0], 45);
});
test('every note that starts also ends: ties, gate, mute, stop', () => {
  const r = rig(); let p = P.toggleTie(P.addNote(P.addNote(null, 0, 50), 4, 52), 1); p = P.nextRepeat(p, 4);
  r.e.message({ t: 'pattern', track: 1, slot: 0, pattern: p }); r.e.message({ t: 'play', on: true }); r.until(3);
  const [on, off] = r.log.filter(x => x.i === 1); assert.equal(on.on, 50); assert.equal(off.off, 50); assert.ok(Math.abs(off.at - on.at - 1.55 * STEP) < 32, 'a tie holds through');
  r.until(6); assert.equal(r.ons(1).filter(x => x.on === 52).length, 2, 'repeat plays twice');
  r.e.message({ t: 'mute', track: 1, on: true }); const n = r.ons(1).length; r.until(30); assert.equal(r.ons(1).length, n); r.e.message({ t: 'mute', track: 1, on: false }); r.until(33); assert.ok(r.ons(1).length > n);
  r.e.message({ t: 'play', on: false }); const open = new Map(); for (const x of r.log.filter(y => y.i === 1)) if (x.on !== undefined) open.set(x.on, 1); else open.delete(x.off); assert.equal(open.size, 0);
});
test('chance plays about as often as it says', () => { const r = rig(); let p = pattern(0, Array.from({ length: 16 }, (_, i) => i)); for (let i = 0; i < 16; i++) p = P.nextChance(P.nextChance(p, i), i); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: p }); r.e.message({ t: 'play', on: true }); r.run(1600 * STEP); assert.ok(Math.abs(r.ons(0).length / 1600 - .5) < .05); });
test('recording snaps to the nearest step and does not play a note twice', () => {
  const r = rig(); r.e.message({ t: 'clock', recording: true }); r.e.message({ t: 'pattern', track: 0, slot: 0, pattern: pattern(3, [6]) }); r.e.message({ t: 'play', on: true });
  r.run(5.7 * STEP); r.e.message({ t: 'on', track: 0, note: 3 }); r.until(9); assert.equal(r.rec[0].step, 6); assert.equal(r.ons(0).length, 1);
  r.run(.2 * STEP); r.e.message({ t: 'on', track: 1, note: 50 }); r.run(3 * STEP); r.e.message({ t: 'off', track: 1, note: 50 }); assert.equal(r.rec.at(-1).kind, 'length'); assert.equal(r.rec.at(-1).length, 3);
});
test('recorded movement glides, leaves a held knob alone and gives it back', () => {
  const e = new Engine(SR), t = e.tracks[1], seen = () => t.instrument.p.cut; e.message({ t: 'set', track: 1, name: 'cut', value: .9 }); e.message({ t: 'clock', bpm: 120 });
  let p = P.setMotion(P.blank(), 'cut', 0, .2); p = P.setMotion(p, 'cut', 1, .4); e.message({ t: 'pattern', track: 1, slot: 0, pattern: p }); e.message({ t: 'play', on: true });
  const run = n => { for (let k = 0; k < n; k += B) e.render(L, R, B); }; run(STEP / 2); assert.ok(seen() > .25 && seen() < .35, `${seen()}`); run(STEP * 2); assert.equal(seen(), .9);
  run(STEP * 13.6); e.message({ t: 'grab', track: 1, name: 'cut', on: true }); run(STEP / 2); assert.equal(seen(), .9); e.message({ t: 'grab', track: 1, name: 'cut', on: false }); run(B); assert.ok(seen() < .4); e.message({ t: 'play', on: false }); run(B); assert.equal(seen(), .9);
});

test('drums: every sound is audible, dies away, and extremes stay in range', () => {
  for (let k = 0; k < 8; k++) for (const v of [0, .5, 1]) {
    const d = new Drums(SR), o = new Float32Array(SR * 8); for (const f of ['tune', 'decay', 'tone', 'own']) d.set(`${SOUNDS[k]}.${f}`, v); d.noteOn(k, 1); d.render(o, o.length);
    const peak = o.reduce((m, x) => Math.max(m, Math.abs(x)), 0); assert.ok(peak > .1 && peak <= 1, `${SOUNDS[k]} ${v}: ${peak}`); assert.ok(Math.abs(o.at(-1)) < 1e-4, `${SOUNDS[k]} rings on`);
  }
});
test('drums: the closed hat cuts the open one', () => { const d = new Drums(SR), o = new Float32Array(4800); d.noteOn(4); d.render(o, 4800); d.noteOn(3); d.render(o, 4800); assert.equal(d.voices[4].on, false); });
test('drums: a tone well under half the sample rate has little aliasing', () => {
  const d = new Drums(SR), n = 8192, o = new Float32Array(n); d.set('kick.tone', 0); d.set('kick.tune', 1); d.set('kick.decay', 1); d.noteOn(0); d.render(o, n); d.render(o, n);
  let hi = 0, all = 0; for (let i = 1; i < n; i++) { hi += (o[i] - o[i - 1]) ** 2; all += o[i] ** 2; } assert.ok(hi / all < .01);
});

test('15 minutes of careless jamming never stops the clock, breaks the sound or leaves the range', { timeout: 120000 }, () => {
  const e = new Engine(SR), p = newProject(true); let s = 99, last = -1, worst = 0; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, any = n => Math.floor(rnd() * n);
  e.onevent = m => { if (m.t === 'step') { assert.ok(m.playing); assert.ok(m.step === last || m.step === last + 1); last = m.step; } };
  p.tracks.forEach((t, i) => { e.message({ t: 'patch', track: i, values: t.patch }); t.variations.forEach((pattern, slot) => e.message({ t: 'pattern', track: i, slot, pattern })); });
  e.message({ t: 'sample', id: 'x', sample: { rate: 44100, channels: 2, data: Int16Array.from({ length: 60000 }, (_, k) => 30000 * Math.sin(k * .03)) } }); e.message({ t: 'pads', track: 2, ids: Array(12).fill('x') });
  e.message({ t: 'play', on: true });
  const blocks = 900 * SR / B;
  for (let b = 0; b < blocks; b++) {
    if (b % 37 === 0) { const track = any(3), slot = any(8), v = p.tracks[track].variations;
      [() => e.message({ t: 'queue', track, slot }), () => e.message({ t: 'borrow', track, slot }), () => e.message({ t: 'giveback', track }), () => e.message({ t: 'jump', track, slot: any(3) }), () => e.message({ t: 'clock', when: ['now', 'beat', 'bar', 'end'][any(4)], swing: rnd(), bpm: 60 + any(150), recording: rnd() < .5 }),
        () => { v[slot] = P.stir(v[slot] || pattern(track === 1 ? 40 : 1), track !== 1, rnd); e.message({ t: 'pattern', track, slot, pattern: v[slot] }); }, () => { v[slot] = P.setBars(v[slot], [1, 2, 4][any(3)]); e.message({ t: 'pattern', track, slot, pattern: v[slot] }); }, () => { if (slot > 3) e.message({ t: 'pattern', track, slot, pattern: null }); },
        () => e.message({ t: 'on', track, note: track === 1 ? 40 + slot : slot }), () => e.message({ t: 'off', track, note: track === 1 ? 40 + slot : slot }), () => e.message({ t: 'mute', track, on: rnd() < .3 }), () => { const k = Object.keys(p.tracks[track].patch); e.message({ t: 'set', track, name: k[any(k.length)], value: rnd() < .5 ? 0 : 1 }); }, () => e.message({ t: 'perform', name: ['repeat', 'filter', 'crush', 'throw', 'drop'][any(5)], amount: rnd() < .5 ? null : [.5, 1, 2, 4][any(4)] / (rnd() < .5 ? 1 : 4) }), () => e.message({ t: 'mix', track, drive: rnd(), duck: rnd(), delay: rnd(), reverb: rnd() }), () => e.message({ t: 'effects', values: { 'delay.time': any(6), 'delay.repeats': rnd(), 'reverb.type': any(2), 'reverb.decay': rnd(), glue: rnd(), tape: rnd() } })][any(15)](); }
    e.render(L, R, B); for (let i = 0; i < B; i += 8) { const a = Math.abs(L[i]); if (!(a <= .951)) worst = a; }
  }
  assert.equal(worst, 0); assert.ok(last > 900);
});
