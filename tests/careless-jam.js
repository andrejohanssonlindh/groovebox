import assert from 'node:assert/strict';
import { ARPS } from '../audio/arp.js';
import { Engine } from '../audio/engine.js';
import { OWN } from '../audio/own.js';
import { EFFECTS, FX_CONTROLS } from '../js/controls.js';
import { newProject } from '../js/patches.js';
import * as P from '../js/patterns.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B);
const pattern = n => P.setBars(P.addNote(P.addNote(null, 0, n), 6, n + 1), 1);

/* Five minutes of careless jamming must never stop the clock, break the sound or leave the range.
   Three files run this with different luck, so that together they make 15 minutes and can run side by side. */
export function carelessJam(seed) {
  const e = new Engine(SR), p = newProject(true); let s = seed, last = -1, worst = 0; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, any = n => Math.floor(rnd() * n);
  e.onevent = m => { if (m.t === 'step') { assert.ok(m.playing); assert.ok(m.step === last || m.step === last + 1); last = m.step; } };
  p.tracks.forEach((t, i) => { e.message({ t: 'patch', track: i, values: t.patch }); t.variations.forEach((pattern, slot) => e.message({ t: 'pattern', track: i, slot, pattern })); });
  e.message({ t: 'sample', id: 'x', sample: { rate: 44100, channels: 2, data: Int16Array.from({ length: 60000 }, (_, k) => 30000 * Math.sin(k * .03)) } }); e.message({ t: 'pads', track: 4, ids: Array(12).fill('x') });
  e.message({ t: 'play', on: true });
  const blocks = 300 * SR / B;
  for (let b = 0; b < blocks; b++) {
    if (b % 37 === 0) { const track = any(5), slot = any(8), v = p.tracks[track].variations;
      [() => e.message({ t: 'queue', track, slot }), () => e.message({ t: 'borrow', track, slot }), () => e.message({ t: 'giveback', track }), () => e.message({ t: 'jump', track, slot: any(3) }), () => e.message({ t: 'clock', when: ['now', 'beat', 'bar', 'end'][any(4)], swing: rnd(), bpm: 60 + any(150), recording: rnd() < .5 }),
        () => { v[slot] = P.stir(v[slot] || pattern(track % 4 ? 40 : 1), track % 4 === 0, rnd); e.message({ t: 'pattern', track, slot, pattern: v[slot] }); }, () => { v[slot] = P.setBars(v[slot], [1, 2, 4][any(3)]); e.message({ t: 'pattern', track, slot, pattern: v[slot] }); }, () => { if (slot > 3) e.message({ t: 'pattern', track, slot, pattern: null }); },
        () => e.message({ t: 'on', track, note: track % 4 ? 40 + slot : slot }), () => e.message({ t: 'off', track, note: track % 4 ? 40 + slot : slot }), () => e.message({ t: 'mute', track, on: rnd() < .3 }), () => { const k = Object.keys(p.tracks[track].patch); e.message({ t: 'set', track, name: k[any(k.length)], value: rnd() < .5 ? 0 : 1 }); }, () => e.message({ t: 'perform', name: ['repeat', 'filter', 'crush', 'throw', 'drop', 'glitch'][any(6)], amount: rnd() < .5 ? null : [.5, 1, 2, 4][any(4)] / (rnd() < .5 ? 1 : 4), mode: any(9) }), () => e.message({ t: 'mix', track, drive: rnd(), duck: rnd(), delay: rnd(), reverb: rnd(), glitch: rnd() }), () => { const at = v[slot]?.steps.findIndex(x => x.notes.length) ?? -1, k = Object.keys(p.tracks[track].patch); if (at >= 0) { v[slot] = P.setLock(v[slot], at, k[any(k.length)], rnd() < .5 ? 0 : 1); e.message({ t: 'pattern', track, slot, pattern: v[slot] }); } },
        () => { const k = [...Object.keys(p.tracks[track].patch), 'mix.level', 'mix.pan', 'mix.drive', 'mix.reverb', 'pitch', 'kick.pitch', 'snare.pitch', 'pad1.pitch', 'cut@rate', 'cut@depth', 'mix.level@rate', 'mix.glitch', 'mix.filter', 'mix.chorus', 'fx.filter.cut']; e.message({ t: 'lfos', track, list: Array.from({ length: any(5) }, () => ({ to: k[any(k.length)], shape: any(6), rate: rnd(), times: 2 ** any(8), key: rnd() < .3, depth: rnd(), sync: rnd() < .5, again: rnd() < .5, low: 0, high: 1 })) }); }, () => e.message({ t: 'effects', values: { 'delay.time': any(6), 'delay.repeats': rnd(), 'reverb.type': any(2), 'reverb.decay': rnd(), glue: rnd(), tape: rnd() } }), () => { const k = Object.keys(EFFECTS)[any(Object.keys(EFFECTS).length)], { low, high, kind } = EFFECTS[k], v = low + rnd() * (high - low); e.message({ t: 'effects', values: { [k]: kind === 'knob' ? v : Math.round(v) } }); }, () => e.message({ t: 'own', track, list: OWN.filter(() => rnd() < .5) }), () => { const k = Object.keys(FX_CONTROLS)[any(Object.keys(FX_CONTROLS).length)], { low, high, kind } = FX_CONTROLS[k], v = low + rnd() * (high - low); e.message({ t: 'set', track, name: k, value: kind === 'knob' ? v : Math.round(v) }); }, () => e.message({ t: 'arp', track, on: rnd() < .7, way: ARPS[any(8)], speed: any(8), octaves: 1 + any(4), pad: any(3) })][any(21)](); }
    e.render(L, R, B); for (let i = 0; i < B; i += 8) { const a = Math.abs(L[i]); if (!(a <= .951)) worst = a; }
  }
  assert.equal(worst, 0); assert.ok(last > 300);
}
