/* Knobs set for one step alone, and LFOs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { lfoHertz, RATIOS, reachOf, SHAPES, spanOf, SPANS, waveAt } from '../audio/lfo.js';
import { Engine } from '../audio/engine.js';
import { bendBy } from '../audio/lfo.js';
import * as box from '../js/box.js';
import { backup, readBackup } from '../js/files.js';
import { makeTrack, newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';
import { Store } from '../js/store.js';
import { upgrade } from '../js/upgrade.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), STEP = SR * 15 / 120, KICK = 0, SNARE = 1;
const make = list => { const e = new Engine(SR, B, list); e.message({ t: 'clock', bpm: 120, swing: 0 }); return e; };
const until = (e, step, pos = .3) => { while (e.seq.step < step || e.seq.pos < pos) e.render(L, R, B); };
const run = (e, seconds, each = () => {}) => { for (let i = 0; i < seconds * SR / B; i++) { e.render(L, R, B); each(L, R); } };
const load = (e, type, pattern, track = 0) => { e.message({ t: 'patch', track, values: makeTrack(type).patch }); e.message({ t: 'pattern', track, slot: 0, pattern }); };
const lfo = (to, more = {}) => ({ to, shape: 0, rate: 1 / 3, depth: 1, sync: true, again: false, low: 0, high: 1, ...more });

test('a drum step has its own knobs, and the next hit of that drum is as before', () => {
  let p = [0, 4, 8].reduce((q, s) => P.addNote(q, s, SNARE), P.addNote(null, 6, KICK)); p = P.setLock(P.setLock(p, 4, 'snare.decay', .9), 4, 'snare.reverb', 1);
  const e = make(['drums']), d = e.tracks[0].instrument; load(e, 'drums', p); const { decay } = d.p.snare, { reverb } = d.pipes[SNARE]; e.message({ t: 'play', on: true });
  until(e, 1); assert.equal(d.p.snare.decay, decay); until(e, 4); assert.deepEqual([d.p.snare.decay, d.pipes[SNARE].reverb], [.9, 1]); assert.ok(e.tracks[0].strips[SNARE].now.reverb > .99, 'there from the first sample');
  until(e, 6); assert.equal(d.p.snare.decay, .9, 'a kick leaves the snare ringing as it was'); until(e, 8); assert.deepEqual([d.p.snare.decay, d.pipes[SNARE].reverb], [decay, reverb]);
});
test('a ghost note is quieter, and only that one', () => {
  const e = make(['drums']); let p = [0, 4, 8].reduce((q, s) => P.addNote(q, s, SNARE), null); p = P.setLock(p, 4, 'snare.level', .4); load(e, 'drums', p); e.message({ t: 'play', on: true });
  const peaks = [0, 4, 8].map(s => { let top = 0; while (e.seq.step < s) e.render(L, R, B); while (e.seq.step < s + 2) { e.render(L, R, B); top = Math.max(top, ...L); } return top; });
  assert.ok(peaks[1] < peaks[0] * .5 && peaks[2] > peaks[0] * .7, `${peaks}`);
});
test('a synth step: its knobs win over recorded movement, a tied step adds to them, and hands play the plain sound', () => {
  let p = P.setSpan(P.addNote(P.addNote(null, 2, 45), 8, 45), 2, 3); p = P.setLock(P.setLock(p, 2, 'cut', .2), 4, 'emp', .9); p = P.setMotion(p, 'cut', 2, .8);
  const e = make(['glod']), g = e.tracks[0].instrument; load(e, 'glod', p); const { cut, emp } = g.p; e.message({ t: 'play', on: true });
  until(e, 2); assert.equal(g.p.cut, .2); until(e, 4); assert.deepEqual([g.p.cut, g.p.emp], [.2, .9]); until(e, 8); assert.deepEqual([g.p.cut, g.p.emp], [cut, emp]);
  until(e, 18); assert.equal(g.p.cut, .2); e.message({ t: 'on', track: 0, note: 50 }); assert.notEqual(g.p.cut, .2);
});
test('a finger on a knob wins over the step', () => {
  const e = make(['glod']), g = e.tracks[0].instrument; load(e, 'glod', P.setLock(P.addNote(null, 2, 45), 2, 'cut', .2)); e.message({ t: 'play', on: true }); until(e, 1);
  e.message({ t: 'grab', track: 0, name: 'cut', on: true }); e.message({ t: 'set', track: 0, name: 'cut', value: .77 }); until(e, 2); assert.equal(g.p.cut, .77); e.message({ t: 'grab', track: 0, name: 'cut', on: false }); assert.equal(g.p.cut, .2);
});
test('note length and the mix can be set for a step', () => {
  const e = make(['glod']); load(e, 'glod', P.setLock(P.setLock(P.addNote(P.addNote(null, 2, 45), 6, 45), 2, 'gate', .1), 2, 'mix.pan', 0)); e.message({ t: 'mix', track: 0, pan: .6 }); e.message({ t: 'play', on: true });
  until(e, 2); assert.equal(e.seq.tracks[0].gate, .1); assert.equal(e.tracks[0].mix.pan, 0); assert.equal(e.seq.tracks[0].count, 0, 'over already'); until(e, 6); assert.equal(e.seq.tracks[0].gate, .55); assert.equal(e.tracks[0].mix.pan, .6);
});

test('waves stay within reach, and keep time with the beat', () => {
  for (let s = 0; s < SHAPES.length; s++) { let low = 9, high = -9; for (let x = 0; x < 200; x += .01) { const v = waveAt(s, x, 3); low = Math.min(low, v); high = Math.max(high, v); } assert.ok(low >= -1 && high <= 1 && low < -.9 && high > .9, `${SHAPES[s]} ${low} ${high}`); }
  assert.equal(spanOf(0), 128); assert.equal(spanOf(1), 1); assert.equal(spanOf(3 / 9), 16); assert.ok(lfoHertz(0) < .05 && lfoHertz(1) > 25);
});
test('an LFO moves the grain size around where the knob is, in time, and gives it back', () => {
  const e = make(['sampler']), pad = e.tracks[0].instrument.pads[0], name = 'pad1.size'; load(e, 'sampler', P.addNote(null, 0, 0)); e.message({ t: 'lfos', track: 0, list: [lfo(name)] }); e.message({ t: 'play', on: true });
  until(e, 4, .02); assert.ok(Math.abs(pad.size - .95) < .01, `a quarter of a bar in, ${pad.size}`); until(e, 12, .02); assert.ok(pad.size < .01); until(e, 20, .02); assert.ok(pad.size > .94, 'the same place in the next bar');
  e.message({ t: 'set', track: 0, name, value: .9 }); until(e, 28, .02); assert.ok(Math.abs(pad.size - .4) < .01, 'around the new place'); e.message({ t: 'lfos', track: 0, list: [] }); assert.equal(pad.size, .9);
});
test('an LFO reaches every kind of track, its mix and its note length, and runs while the music stands still', () => {
  for (const [type, name] of [['drums', 'snare.tune'], ['drums', 'mix.pan'], ['glod', 'cut'], ['fold', 'fold'], ['veck', 'fold'], ['veck', 'wav'], ['poly', 'cut'], ['sampler', 'pad3.tone'], ['glod', 'mix.reverb'], ['poly', 'gate']]) {
    const e = make([type]), t = e.tracks[0], { level, pan, drive, duck, delay, reverb } = makeTrack(type); load(e, type, null); e.message({ t: 'mix', track: 0, level, pan, drive, duck, delay, reverb }); e.message({ t: 'lfos', track: 0, list: [lfo(name, { sync: false, rate: .6 })] });
    const read = () => ['mix.pan', 'cut', 'pad3.tone'].includes(name) ? t.lfos.get(name).value : name === 'gate' ? e.seq.tracks[0].gate : name.startsWith('mix.') ? t.mix[name.slice(4)] : t.instrument.where ? t.instrument.where[name][0][name.split('.')[1]] : t.instrument.p[name];
    let low = 9, high = -9; run(e, 1.2, () => { const v = read(); low = Math.min(low, v); high = Math.max(high, v); }); assert.ok(high - low > .48 && low >= 0 && high <= 1, `${type} ${name}: ${low} to ${high}`);
  }
});
test('an LFO that starts over does so with each note of its own drum', () => {
  const e = make(['drums']), d = e.tracks[0].instrument; load(e, 'drums', P.addNote(P.addNote(null, 3, SNARE), 6, KICK)); e.message({ t: 'set', track: 0, name: 'snare.tune', value: .5 }); e.message({ t: 'lfos', track: 0, list: [lfo('snare.tune', { shape: 2, again: true })] }); e.message({ t: 'play', on: true });
  until(e, 3, .01); assert.ok(d.p.snare.tune > .98); until(e, 6, .3); assert.ok(d.p.snare.tune < .85, 'the kick does not restart it');
});
test('LFOs on a held sound make no clicks', () => {
  for (const [name, shape] of [['cut', 3], ['mix.level', 3], ['mix.pan', 1]]) {
    const jump = list => { const e = make(['glod']); load(e, 'glod', null); e.message({ t: 'mix', track: 0, level: .5, delay: 0, reverb: 0 }); e.message({ t: 'lfos', track: 0, list }); e.message({ t: 'on', track: 0, note: 33 }); run(e, .4); let top = 0, last = L[B - 1]; run(e, 1.5, l => { for (const x of l) { top = Math.max(top, Math.abs(x - last)); last = x; } }); return top; };
    assert.ok(jump([lfo(name, { shape, rate: .7, sync: false })]) < Math.max(.12, jump([]) * 4), name);
  }
});

/* The strength of one frequency in a sound */
const tone = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(6.283185 * i / x.length), p = 6.283185 * hz * i / SR; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } return Math.hypot(a, b) * 4 / x.length; };
const plain = { o1on: 1, o2on: 0, o3on: 0, o1wav: 0, o1lvl: .7, noise: 0, drv: 0, emp: 0, cut: .95, cont: 0, sus: 1, atk: 0, lpit: 0, lflt: 0, depth: 0 };
const held = (type, values, list, note = 57, seconds = 1) => { const e = make([type]); load(e, type, null); e.message({ t: 'patch', track: 0, values }); e.message({ t: 'set', track: 0, name: 'age', value: 0 }); e.message({ t: 'mix', track: 0, level: .6, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0 }); e.message({ t: 'effects', values: { glue: 0, tape: 0 } }); e.message({ t: 'lfos', track: 0, list }); e.message({ t: 'on', track: 0, note }); run(e, .3); const out = []; run(e, seconds, l => out.push(...l)); return out; };
const RATE_500 = Math.log2(500 / 64 / .03) / 10; // 64 times this is 500 Hz

test('a pitch bend is even in semitones when slow, and leaves the note in tune when fast', () => {
  assert.ok(Math.abs(bendBy(1, 12, 1) - 2) < 1e-9 && Math.abs(bendBy(-1, 12, 1) - .5) < 1e-9); assert.ok(Math.abs(bendBy(1, 12, 200) + bendBy(-1, 12, 200) - 2) < 1e-9); assert.ok(bendBy(-1, 24, 200) < 0, 'through zero');
});
test('an LFO on the pitch at 500 Hz is FM: new tones at the note plus and minus 500 Hz, and the note stays where it was', () => {
  const fast = { shape: 0, rate: RATE_500, times: 64, sync: false, depth: .7, low: -24, high: 24 }, was = held('glod', plain, []), fm = held('glod', plain, [lfo('pitch', fast)]);
  const hz = [218, 219, 220, 221, 222].reduce((best, f) => tone(was, f) > tone(was, best) ? f : best, 220); assert.ok(tone(fm, hz) > .02, 'the note'); assert.ok(tone(fm, hz + 500) > tone(was, hz + 500) * 5 && tone(fm, hz + 500) > .02, `${tone(fm, hz + 500)} was ${tone(was, hz + 500)}`);
});
test('level at 500 Hz is ring-like, and every quick knob changes its sound without breaking it', () => {
  const fast = { shape: 0, rate: RATE_500, times: 64, sync: false, depth: 1 }, am = held('glod', plain, [lfo('mix.level', fast)]), was = held('glod', plain, []); assert.ok(tone(am, 720) + tone(am, 719) + tone(am, 721) > 5 * (tone(was, 720) + tone(was, 719) + tone(was, 721)));
  for (const type of ['glod', 'fold', 'poly', 'veck']) for (const name of ['pitch', type === 'fold' || type === 'veck' ? 'tone' : 'cut', 'mix.pan']) for (const times of [1, 16, 128]) {
    const bend = name === 'pitch' ? { low: -24, high: 24 } : {}, values = name === 'pitch' || name === 'mix.pan' ? {} : { [name]: .5 }, x = held(type, values, [lfo(name, { rate: 1, times, sync: false, ...bend })], 57, .3), y = held(type, values, [], 57, .3); let d = 0; for (let i = 0; i < x.length; i++) { assert.ok(Math.abs(x[i]) < 1.01, `${type} ${name} ×${times}: ${x[i]}`); d = Math.max(d, Math.abs(x[i] - y[i])); } assert.ok(d > .002, `${type} ${name} ×${times}`);
  }
});
test('an LFO that follows the note gives the same tone all over the keyboard, glide, chords and bend included', () => {
  const two = { shape: 0, rate: RATIOS.indexOf(2) / (RATIOS.length - 1), times: 64, sync: true, key: true, depth: .7, low: -24, high: 24 };
  for (const note of [45, 57, 69]) { const hz = 440 * 2 ** ((note - 69) / 12), x = held('glod', plain, [lfo('pitch', two)], note), at = k => Math.max(...[-2, -1, 0, 1, 2].map(d => tone(x, hz * k + d))); assert.ok(at(3) > .02 && at(3) > at(2.5) * 8 && at(3) > at(3.4) * 8, `${note}: ${at(3)}, beside it ${at(2.5)} ${at(3.4)}`); }
  for (const type of ['glod', 'fold', 'poly', 'veck']) { const e = make([type]); load(e, type, null); e.message({ t: 'lfos', track: 0, list: [lfo('pitch', two)] }); const l = e.tracks[0].lfos.get('pitch'); for (const note of [57, 69]) { e.message({ t: 'on', track: 0, note }); run(e, 1.5); assert.ok(Math.abs(l.hertz / (880 * 2 ** ((note - 69) / 12)) - 1) < .001, `${type} ${note}: ${l.hertz}`); e.message({ t: 'off', track: 0, note }); run(e, .1); } }
  const e = make(['poly']); load(e, 'poly', null); e.message({ t: 'lfos', track: 0, list: [lfo('pitch', two)] }); for (const note of [64, 57, 72]) e.message({ t: 'on', track: 0, note }); run(e, .1); assert.ok(Math.abs(e.tracks[0].lfos.get('pitch').hertz - 440) < .01, 'the lowest of a chord');
});
test('drums and pads bend too, and are as before when the LFO goes', () => {
  const hit = list => { const e = make(['drums']); load(e, 'drums', null); e.message({ t: 'lfos', track: 0, list }); e.message({ t: 'lfos', track: 0, list: list.filter(l => !l.gone) }); e.message({ t: 'on', track: 0, note: SNARE }); const out = []; run(e, .3, l => out.push(...l)); return out; }, was = hit([]), bent = { low: -24, high: 24, rate: 1, times: 16, sync: false };
  assert.notDeepEqual(hit([lfo('snare.pitch', bent)]), was); assert.deepEqual(hit([lfo('kick.pitch', bent)]), was); assert.deepEqual(hit([lfo('snare.pitch', { ...bent, gone: true })]), was);
  const e = make(['sampler']), quick = e.tracks[0].instrument.quick[2]; e.message({ t: 'lfos', track: 0, list: [lfo('pad3.pitch', bent), lfo('pad3.tone')] }); run(e, .1); assert.ok(quick.pitch && quick.tone); e.message({ t: 'lfos', track: 0, list: [] }); assert.ok(!quick.pitch && !quick.tone);
});
test('the multiplier keeps an LFO in time, and one LFO moves the speed and the reach of another', () => {
  const turns = (list, seconds = 4) => { const e = make(['glod']); load(e, 'glod', null); e.message({ t: 'lfos', track: 0, list }); run(e, seconds); return e.tracks[0].lfos.get('cut'); };
  const free = { sync: false, rate: .5 }; assert.ok(Math.abs(turns([lfo('cut', { ...free, times: 8 })]).turns / turns([lfo('cut', free)]).turns - 8) < .01); assert.ok(Math.abs(turns([lfo('cut', { times: 4 })]).turns - 8) < .05, 'two bars, four waves in each');
  const up = turns([lfo('cut', free), lfo('cut@rate', { shape: 3, rate: 0, depth: .7, sync: false })], 2).turns, was = turns([lfo('cut', free)], 2).turns; assert.ok(up > was * 3, `${up} from ${was}`);
  const e = make(['glod']); load(e, 'glod', null); e.message({ t: 'lfos', track: 0, list: [lfo('cut', { ...free, depth: .5, rate: .8 }), lfo('cut@depth', { shape: 3, rate: 1 / 3, depth: 1 })] }); e.message({ t: 'play', on: true }); const reach = []; for (const s of [6, 14]) { until(e, s); reach.push(e.tracks[0].lfos.get('cut').reach); } assert.ok(reach[0] > .45 && reach[1] < .02, `${reach}`);
});
test('an LFO on an effect moves it and gives it back', () => {
  const e = make(['glod']), name = 'delay.repeats', seen = []; e.message({ t: 'effects', values: { [name]: .5 } }); const set = e.setEffect.bind(e); e.setEffect = (k, v) => { if (k === name) seen.push(v); set(k, v); };
  e.message({ t: 'lfos', list: [lfo(name, { sync: false, rate: .6 })] }); run(e, 1); assert.ok(Math.max(...seen) > .9 && Math.min(...seen) < .1); e.message({ t: 'effects', values: { [name]: .3 } }); e.message({ t: 'lfos', list: [] }); assert.equal(seen.at(-1), .3);
});
test('LFOs on LFOs and on the effects: names, removal, undo and backup', async () => {
  const store = new Store(newProject(true)); box.initBox(store); const one = { shape: 0, rate: .3, times: 32, depth: .5, sync: true, again: false };
  box.setLfo(1, 'cut', one); box.setLfo(1, 'cut@rate', one); box.setLfo(1, 'cut@rate@depth', one); box.setLfo(null, 'delay.repeats', one); assert.equal(box.lfoTarget(1, 'cut@rate'), 'LFO 1 speed'); assert.equal(box.lfoTarget(1, 'cut@rate@depth'), 'LFO 2 reach');
  box.setLfo(1, 'pitch', { ...one, key: true });
  const file = await backup({ project: { ...store.project }, userPatches: [] }, () => null).arrayBuffer(), read = readBackup(file).project; assert.deepEqual(read.tracks[1].lfos, store.project.tracks[1].lfos); assert.deepEqual(read.lfos, store.project.lfos);
  assert.equal(read.tracks[1].lfos[3].key, true); box.setLfo(1, 'pitch', null); box.setLfo(1, 'cut', null); assert.equal(box.lfosAt(1).length, 0); box.undo(); assert.equal(box.lfosAt(1).length, 3); box.setLfo(null, 'delay.repeats', null); assert.equal(box.lfosAt(null).length, 0); box.undo(); assert.equal(box.lfosAt(null).length, 1);
  const odd = structuredClone(store.project); odd.tracks[1].lfos = [{ ...one, to: 'cut@rate' }, { ...one, to: 'emp', times: 7 }, { ...one, to: 'emp@rate@rate@rate' }, { ...one, to: 'emp@speed' }, { ...one, to: 'pitch' }]; odd.lfos = [{ ...one, to: 'cut' }, { ...one, to: 'delay.time' }];
  const kept = readBackup(await backup({ project: odd, userPatches: [] }, () => null).arrayBuffer()).project; assert.deepEqual(kept.tracks[1].lfos.map(l => [l.to, l.times]), [['emp', undefined], ['pitch', 32]]); assert.deepEqual(kept.lfos, []);
});

test('patterns carry step knobs along and let go of them with the notes', () => {
  const p = P.setLock(P.addNote(null, 3, 45), 3, 'cut', .2), before = JSON.stringify(p), at = (q, s) => q.steps[s].k;
  assert.deepEqual(at(P.shift(p, 2), 5), { cut: .2 }); assert.deepEqual(at(P.setBars(p, 2), 19), { cut: .2 }); assert.deepEqual(at(P.setChord(p, 3, [50]), 3), { cut: .2 }); assert.equal(at(P.setChord(p, 3, []), 3), undefined); assert.equal(at(P.removeNote(p, 3, 45), 3), undefined); assert.ok(!('k' in P.clearLocks(p, 3).steps[3]));
  const long = P.setLock(P.setSpan(p, 3, 4), 5, 'cut', .7); assert.equal(P.lockAt(long, 4, 'cut'), .2); assert.equal(P.lockAt(long, 6, 'cut'), .7); assert.equal(P.lockAt(long, 7, 'cut'), undefined); assert.deepEqual(at(P.setSpan(long, 3, 3), 5), { cut: .7 }); assert.equal(JSON.stringify(p), before);
});
test('steps and LFOs through the box: one reset for the drum, undo, and removing a hit', () => {
  const store = new Store(newProject(true)), i = 0, slot = box.live.slots[0] || 0; box.initBox(store); const at = { slot, step: 4, sound: SNARE }; box.editPattern(i, 'x', p => P.addNote(p, 4, KICK), null, slot); store.project.tracks[i].variations[slot].steps[4].notes.some(n => n.n === SNARE) || box.editPattern(i, 'x', p => P.addNote(p, 4, SNARE), null, slot);
  box.setLock(i, at, 'snare.tone', .9); box.setLock(i, { ...at, sound: KICK }, 'kick.tune', .1); assert.equal(box.stepValue(i, at, 'snare.tone'), .9); assert.deepEqual(box.locksOf(i, at), ['snare.tone']);
  box.clearLocks(i, at); assert.deepEqual(box.locksOf(i, at), []); assert.deepEqual(box.stepAt(i, at).k, { 'kick.tune': .1 }); box.undo(); assert.deepEqual(box.locksOf(i, at), ['snare.tone']);
  box.editPattern(i, 'x', p => box.withoutHit(i, p, 4, SNARE, [SNARE]), null, slot); assert.deepEqual(box.stepAt(i, at).k, { 'kick.tune': .1 });
  const one = { shape: 0, rate: .3, depth: .5, sync: true, again: false }; box.setLfo(1, 'cut', one); assert.equal(box.lfoOf(1, 'cut').depth, .5); box.setLfo(1, 'cut', null); assert.equal(box.lfoOf(1, 'cut'), undefined); box.undo(); assert.ok(box.lfoOf(1, 'cut'));
});
test('a backup keeps both, throws out what makes no sense, and jams from before have neither', async () => {
  const project = newProject(true), t = project.tracks[1], step = t.variations[0].steps.findIndex(s => s.notes.length); t.variations[0] = P.setLock(t.variations[0], step, 'cut', .3); t.lfos = [{ to: 'mix.pan', shape: 5, rate: .4, depth: .6, sync: false, again: true }];
  const read = async p => readBackup(await backup({ project: p, userPatches: [] }, () => null).arrayBuffer()).project; assert.deepEqual((await read(project)).tracks, project.tracks);
  const odd = structuredClone(project); Object.assign(odd.tracks[1].variations[0].steps[step].k, { cut: 7, nothing: 1, constructor: 2, o1wav: 2.4 }); odd.tracks[1].lfos.push({ to: 'cut', depth: 'x', shape: 99 }, { to: 'lwav' }, { to: 'toString' }, null); odd.tracks[0].lfos = 'no';
  const back = await read(odd); assert.deepEqual(back.tracks[1].variations[0].steps[step].k, { cut: 1, o1wav: 2 }); assert.deepEqual(back.tracks[1].lfos.map(l => [l.to, l.depth, l.shape]), [['mix.pan', .6, 5], ['cut', 0, 5]]); assert.deepEqual(back.tracks[0].lfos, []);
  const old = structuredClone(project); for (const x of old.tracks) { delete x.lfos; for (const v of x.variations) for (const s of v?.steps || []) delete s.k; } assert.ok(upgrade({ project: old }).project.tracks.every(x => x.lfos.length === 0));
});
