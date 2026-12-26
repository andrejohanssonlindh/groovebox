/* The filter and the chorus, on Mix and on a single track. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';
import { Chorus, CHORUSES, chorusDefaults, ChorusHand } from '../audio/effects/chorus.js';
import { Filter, filterDefaults, FilterHand, FILTERS } from '../audio/effects/filter.js';
import * as box from '../js/box.js';
import { canLock, canWave, controlOf, isQuick } from '../js/controls.js';
import { backup, readBackup } from '../js/files.js';
import { EFFECT_DEFAULTS, makeTrack, newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';
import { Store } from '../js/store.js';
import { upgrade } from '../js/upgrade.js';

const SR = 48000, N = 16, B = 128, L = new Float32Array(B), R = new Float32Array(B), rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length), KIND = Object.fromEntries(FILTERS.map((n, k) => [n, k]));
/* How much of a tone comes through, in dB */
function through(set, hz, note = 60, amp = .05) {
  const hand = new FilterHand(), x = new Filter(SR), to = { ...filterDefaults(), ...set }, b = new Float64Array(N); let e = 0;
  for (let k = 0; k < 48000; k += N) { for (let j = 0; j < N; j++) b[j] = amp * Math.sin(2 * Math.PI * hz * (k + j) / SR); hand.run(to); x.run(b, b, 1, hand, note, null); if (k >= 24000) for (const y of b) e += y * y; } return 10 * Math.log10(e / 24000 / (amp * amp / 2) + 1e-15);
}
const mix = (e, track, values) => e.message({ t: 'mix', track, level: .7, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0, glitch: 0, filter: 0, chorus: 0, ...values });
function make(types, effects = {}) { const e = new Engine(SR, B, types); types.forEach((t, track) => { e.message({ t: 'patch', track, values: makeTrack(t).patch }); e.message({ t: 'set', track, name: 'age', value: 0 }); mix(e, track, {}); }); e.message({ t: 'effects', values: { ...EFFECT_DEFAULTS, glue: 0, tape: 0, ...effects } }); e.message({ t: 'clock', bpm: 120, swing: 0, age: 0 }); return e; }
const run = (e, seconds, each = () => {}) => { const l = [], r = []; for (let k = 0; k < seconds * SR / B; k++) { each(k * B / SR); e.render(L, R, B); l.push(...L); r.push(...R); } return { l, r }; };
const bright = a => { let d = 0; for (let k = 1; k < a.length; k++) d += (a[k] - a[k - 1]) ** 2; return Math.sqrt(d / a.length) / (rms(a) + 1e-9); };
const own = (e, track, list, fx = {}) => { e.message({ t: 'patch', track, values: Object.fromEntries(Object.entries({ ...EFFECT_DEFAULTS, ...fx }).map(([k, v]) => [`fx.${k}`, v])) }); e.message({ t: 'own', track, list }); };

test('each kind takes away what it says, as steeply as it says', () => {
  const at = (name, hz, res = 0) => through({ type: KIND[name], cut: Math.log2(1000 / 16) / 10, res }, hz), slope = (name, a, b) => at(name, b) - at(name, a);
  assert.ok(Math.abs(slope('Low 24', 6000, 12000) + 26) < 5, `${slope('Low 24', 6000, 12000)}`); assert.ok(Math.abs(slope('Low 12', 4000, 8000) + 12.5) < 2); assert.ok(Math.abs(slope('High 24', 100, 200) - 24) < 1); assert.ok(Math.abs(slope('High 12', 100, 200) - 12) < 1);
  for (const n of ['Low 24', 'Low 12']) assert.ok(at(n, 60) > -1, n); for (const n of ['High 24', 'High 12']) assert.ok(at(n, 9000) > -1, n);
  assert.ok(at('Band', 1000) > -3 && at('Band', 80) < -15 && at('Band', 12000) < -15); assert.ok(at('Notch', 1000) < -30 && at('Notch', 100) > -1 && at('Notch', 10000) > -1);
  for (const n of ['Low 24', 'Low 12', 'High 24', 'High 12']) assert.ok(at(n, 1000, .8) - at(n, 1000) > 6, `${n} rings`);
});
test('the comb is in tune, follows the notes, and the hollow one leaves out every other overtone', () => {
  const cut = Math.log2(261.63 / 16) / 10; const to = { cut, res: .8, trk: 1 }, up = 440 * 2 ** ((67 - 69) / 12);
  for (const [note, hz] of [[60, 261.63], [67, up]]) for (const name of ['Comb', 'Hollow']) { const set = { ...to, type: KIND[name] }, here = through(set, hz, note); assert.ok(here > through(set, hz * .985, note) && here > through(set, hz * 1.015, note), `${name} ${note}`); const second = through(set, hz * 2, note); assert.ok(name === 'Comb' ? second > here - 6 : second < here - 12, `${name} ${here} ${second}`); }
});
test('wide open it leaves the sound alone, and a vowel changes with the cutoff', () => {
  for (const hz of [50, 500, 4000]) assert.ok(Math.abs(through({ cut: 1, res: 0 }, hz)) < .6); const say = cut => [300, 720, 2150].map(hz => through({ type: KIND.Vowel, cut }, hz)), ah = say(.55), ee = say(.95); assert.ok(ah[1] > ee[1] + 8 && ee[2] > ah[2] + 8);
});
test('nothing runs away or rings for ever, however it is set', () => {
  let s = 3; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let type = 0; type < FILTERS.length; type++) for (const cut of [0, .3, .7, 1]) {
    const hand = new FilterHand(), x = new Filter(SR), l = new Float64Array(N), r = new Float64Array(N), quick = new Float32Array(N); let top = 0, left = 0;
    for (let k = 0; k < 48000 * 5; k += N) { const on = k < 48000; for (let j = 0; j < N; j++) { l[j] = on ? rnd() * 2 - 1 : 0; r[j] = on ? rnd() * 2 - 1 : 0; quick[j] = 2 ** (10 * (rnd() - .5)); } hand.run({ type, cut, res: 1, cont: 1, time: .9, trk: 1 }); if (k % 9600 === 0) x.hit(); x.run(l, r, 1, hand, 20 + rnd() * 90, on ? quick : null); for (const y of [...l, ...r]) { assert.ok(Number.isFinite(y)); if (on) top = Math.max(top, Math.abs(y)); else if (k > 48000 * 4.9) left = Math.max(left, Math.abs(y)); } }
    assert.ok(top < 9, `${FILTERS[type]} ${cut}: ${top}`); assert.ok(left < 2e-3, `${FILTERS[type]} ${cut} still ${left}`);
  }
  for (let kind = 0; kind < CHORUSES.length; kind++) { const hand = new ChorusHand(SR), x = new Chorus(SR), l = new Float64Array(N), r = new Float64Array(N); let top = 0, left = 0; for (let k = 0; k < 48000 * 3; k += N) { const on = k < 48000; for (let j = 0; j < N; j++) l[j] = r[j] = on ? rnd() * 2 - 1 : 0; hand.run({ kind, rate: 1, depth: 1, back: 1, width: 1, bass: .5 }); x.run(l, r, 1, hand); for (const y of [...l, ...r]) { assert.ok(Number.isFinite(y)); if (on) top = Math.max(top, Math.abs(y)); else if (k > 48000 * 2.8) left = Math.max(left, Math.abs(y)); } } assert.ok(top < 5 && left < 1e-3, `${CHORUSES[kind]} ${top} ${left}`); }
});
test('a chorus is wide, stays about as loud, and can leave the bass alone', () => {
  const play = (set, hz, amount = .8) => { const hand = new ChorusHand(SR), x = new Chorus(SR), l = new Float64Array(N), r = new Float64Array(N), a = [], b = []; for (let k = 0; k < 48000 * 6; k += N) { for (let j = 0; j < N; j++) l[j] = r[j] = .4 * (Math.sin(2 * Math.PI * hz * (k + j) / SR) + .5 * Math.sin(2 * Math.PI * hz * 3.1 * (k + j) / SR)); hand.run({ ...chorusDefaults(), ...set }); x.run(l, r, amount, hand); if (k > 4800) { a.push(...l); b.push(...r); } } return { loud: rms(a) / (.4 * Math.sqrt(.625)), apart: rms(a.map((x, k) => x - b[k])) / rms(a) }; };
  for (let kind = 0; kind < 4; kind++) { const w = play({ kind }, 440), m = play({ kind, width: 0 }, 440); assert.ok(w.apart > .2, `${CHORUSES[kind]} ${w.apart}`); assert.ok(m.apart < 1e-9); assert.ok(w.loud > .6 && w.loud < 1.5, `${CHORUSES[kind]} ${w.loud}`); }
  assert.ok(play({ bass: 1 }, 50).apart < play({}, 50).apart * .6);
});
test('one track is filtered and the others are not, and its echo is filtered too', () => {
  const play = list => { const e = make(['veck', 'glod'], {}); mix(e, 0, { filter: 1, delay: .8 }); own(e, 0, list, { 'filter.cut': .3, 'filter.res': 0 }); e.message({ t: 'on', track: 0, note: 50 }); run(e, .6); e.message({ t: 'off', track: 0, note: 50 }); return bright(run(e, .4).l); };
  assert.ok(play(['filter']) < play([]) * .6, `${play(['filter'])} ${play([])}`);
  const e = make(['glod']), plain = make(['glod']); own(e, 0, ['filter', 'chorus']); for (const x of [e, plain]) x.message({ t: 'on', track: 0, note: 45 }); assert.deepEqual(run(e, .5).l, run(plain, .5).l, 'turned down it is not there at all');
});
test('turning, switching kind and going from shared to its own make no click', () => {
  const jump = change => { const e = make(['glod']); e.message({ t: 'patch', track: 0, values: { cut: .35, noise: 0 } }); mix(e, 0, { filter: 1, chorus: .7 }); e.message({ t: 'on', track: 0, note: 33 }); run(e, 1); let last = L[B - 1], most = 0; for (const x of run(e, 2, s => { if (!change) return; const k = Math.round(s * SR / B); if (k % 50 === 0) e.message({ t: 'effects', values: { 'filter.type': k / 50 % 9, 'chorus.kind': k / 50 % 4 } }); if (k === 320) own(e, 0, ['filter', 'chorus'], { 'filter.type': 4, 'chorus.kind': 2 }); if (k === 500) own(e, 0, []); if (k === 600) mix(e, 0, {}); }).l) { most = Math.max(most, Math.abs(x - last)); last = x; } return most; };
  assert.ok(jump(true) < jump(false) * 2.5 + .02, `${jump(true)} ${jump(false)}`);
});
test('the contour opens the filter at each note, for each drum on its own', () => {
  const e = make(['glod', 'drums']); mix(e, 0, { filter: 1 }); own(e, 0, ['filter'], { 'filter.cut': .3, 'filter.cont': 1, 'filter.time': .5 }); e.message({ t: 'on', track: 0, note: 45 }); run(e, .1); const first = bright(run(e, .1).l); run(e, 1.2); assert.ok(first > bright(run(e, .1).l) * 1.5);
  mix(e, 1, { filter: 1 }); e.message({ t: 'on', track: 1, note: 1 }); run(e, .01); assert.ok(e.tracks[1].strips[1].filter.env > .5 && !e.tracks[1].strips[0].filter.env);
});
test('a drum rings on in the comb after it is over, and then nothing is worked out any more', () => {
  const e = make(['drums'], { 'filter.type': KIND.Comb, 'filter.res': 1, 'filter.cut': .4 }); const tail = amount => { mix(e, 0, { filter: amount }); run(e, 3); e.message({ t: 'on', track: 0, note: 2 }); run(e, .6); const { l } = run(e, .1); return bright(l) * rms(l); }; const dry = tail(0); assert.ok(tail(1) > dry * 3 + 1e-6, 'it rings'); run(e, 8); assert.ok(e.tracks[0].strips.every(s => s.quiet >= 200));
});
test('steps and LFOs reach it, and the cutoff follows at every sample', () => {
  assert.ok(canLock('veck', 'fx.filter.type') && canLock('veck', 'mix.filter') && !canLock('drums', 'fx.filter.type') && canWave('drums', 'mix.chorus') && canWave('veck', 'fx.filter.cut') && isQuick('veck', 'fx.filter.cut') && !isQuick('box', 'filter.cut')); assert.ok(controlOf('drums', 'mix.filter'));
  const e = make(['veck']); mix(e, 0, { filter: 1 }); own(e, 0, ['filter'], { 'filter.cut': .5 }); e.message({ t: 'lfos', track: 0, list: [{ to: 'fx.filter.cut', shape: 0, rate: .5, depth: .5, sync: false, again: false, times: 64, low: 0, high: 1 }] }); run(e, .1); assert.equal(e.tracks[0].quick.filter.length, 16); e.message({ t: 'on', track: 0, note: 50 }); assert.ok(run(e, .5).l.every(Number.isFinite)); e.message({ t: 'lfos', track: 0, list: [] }); assert.equal(e.tracks[0].quick.filter, null);
  const p = make(['glod']); own(p, 0, ['filter']); p.message({ t: 'pattern', track: 0, slot: 0, pattern: P.setLock(P.addNote(P.addNote(null, 2, 45), 4, 45), 2, 'fx.filter.type', 6) }); p.message({ t: 'play', on: true }); const { filter } = p.tracks[0].own; while (p.seq.step < 2) p.render(L, R, B); assert.equal(filter.type, 6); while (p.seq.step < 4) p.render(L, R, B); assert.equal(filter.type, 0);
});
test('through the box: heard at once, kept in backups, and older jams come without it', async () => {
  const store = new Store(newProject(true)); box.initBox(store); assert.equal(box.amount(1, 'filter'), 0); box.setOwn(1, 'filter', true); assert.equal(box.amount(1, 'filter'), 1); box.setAmount(1, 'filter', .5); box.setOwn(1, 'filter', false); box.setOwn(1, 'filter', true); assert.equal(box.amount(1, 'filter'), .5, 'one that is up stays where it is'); box.setAmount(0, 'chorus', .4); assert.equal(box.amount(0, 'chorus'), .4, 'the drums share one amount');
  const back = readBackup(await backup(store, () => null).arrayBuffer()).project; assert.deepEqual([back.tracks[1].filter, back.tracks[0].chorus, back.tracks[1].own], [.5, .4, ['filter']]);
  const old = structuredClone(store.project); for (const t of old.tracks) { delete t.filter; delete t.chorus; t.glitch = .3; } for (const k in old.effects) if (/^(filter|chorus)/.test(k)) delete old.effects[k]; const now = upgrade({ project: old }).project; assert.ok(now.tracks.every(t => t.filter === 0 && t.chorus === 0 && t.glitch === .3)); assert.equal(now.effects['filter.cut'], EFFECT_DEFAULTS['filter.cut']);
});
