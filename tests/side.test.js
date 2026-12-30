import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../audio/engine.js';

const SR = 48000, B = 128, L = new Float32Array(B), R = new Float32Array(B), off = { on: false, way: 'up', speed: 4, octaves: 1 };
function rig(settings = {}) {
  const e = new Engine(SR, B, ['drums', 'glod']), out = []; let loud = 0;
  const run = seconds => { const end = e.time + seconds; while (e.time < end) { e.render(L, R, B); loud = Math.max(loud, ...L.map(Math.abs)); for (let k = 0; k < e.midi.count; k++) out.push({ at: e.midi.at[k], a: e.midi.bytes[k * 3], n: e.midi.bytes[k * 3 + 1], v: e.midi.bytes[k * 3 + 2], hand: e.midi.hand[k] }); e.midi.count = 0; } };
  const set = v => e.message({ t: 'side', channel: 3, port: 0, spread: false, gate: .5, ...settings, ...v, arp: { ...off, ...settings.arp, ...v?.arp } }), hold = (...n) => n.forEach(note => e.message({ t: 'sidenote', note, accent: 0 })), letGo = (...n) => n.forEach(note => e.message({ t: 'sidenote', note, accent: null }));
  e.message({ t: 'clock', bpm: 120, swing: 0 }); set(); return { e, out, run, set, hold, letGo, loud: () => loud, ons: () => out.filter(m => (m.a & 0xF0) === 0x90), offs: () => out.filter(m => (m.a & 0xF0) === 0x80) };
}
const clean = r => assert.equal(r.ons().length, r.offs().length, 'every note ends');

test('a key goes out on its channel, and nothing is heard here', () => { const r = rig(); r.hold(60); r.run(.2); r.letGo(60); r.run(.05); assert.deepEqual(r.out.map(m => [m.a, m.n, m.hand]), [[0x92, 60, 2], [0x82, 60, 2]]); assert.ok(r.loud() < 1e-3); });
test('a chord spread out has a channel for each note, and they are free again afterwards', () => {
  const r = rig({ spread: true }); r.hold(48, 52, 55); r.run(.1); assert.deepEqual(r.ons().map(m => [m.a, m.n]), [[0x92, 48], [0x93, 52], [0x94, 55]]); r.letGo(52); r.hold(57); r.run(.1); assert.deepEqual([r.ons().at(-1).a, r.ons().at(-1).n], [0x93, 57]); r.letGo(48, 55, 57); r.run(.1); clean(r);
  r.hold(40, 41, 42, 43, 44); r.run(.1); r.letGo(40, 41, 42, 43, 44); r.run(.1); clean(r);
});
for (const playing of [false, true]) test(`the arp goes through the chord in time, ${playing ? 'with the music' : 'while it stands still'}`, () => {
  const r = rig({ arp: { on: true } }); if (playing) r.e.message({ t: 'play', on: true }); r.run(.01); r.hold(48, 52, 55); r.run(2); r.letGo(48, 52, 55); r.run(.6); clean(r);
  const on = r.ons(); assert.deepEqual(on.slice(0, 7).map(m => m.n), [48, 52, 55, 48, 52, 55, 48]); assert.ok(on.every(m => m.a === 0x92)); for (let k = 2; k < on.length; k++) assert.ok(Math.abs(on[k].at - on[k - 1].at - .25) < .002, `${on[k].at - on[k - 1].at}`);
  const o = r.offs()[2]; assert.ok(Math.abs(o.at - on[2].at - .125) < .003, 'as long as the note length says');
});
test('with the music, the arp lands on the steps', () => { const r = rig({ arp: { on: true } }); r.e.message({ t: 'play', on: true }); r.run(.33); r.hold(48, 52); r.run(2); for (const m of r.ons().slice(1)) assert.ok(Math.abs(m.at / .25 - Math.round(m.at / .25)) < .01, `${m.at}`); });
test('nothing is left hanging when it is changed under a held chord, or stopped', () => {
  for (const act of [r => r.set({ channel: 7 }), r => r.set({ spread: true }), r => r.set({ arp: { on: true } }), r => r.set({ channel: 0 }), r => { r.e.message({ t: 'play', on: true }); r.run(.1); r.e.message({ t: 'play', on: false }); }, r => r.e.message({ t: 'panic' })]) for (const on of [false, true]) { const r = rig({ arp: { on } }); r.hold(48, 52, 55); r.run(.4); act(r); r.run(.3); r.letGo(48, 52, 55); r.run(.6); clean(r); }
});
test('it is there still when tracks come and go', () => { const r = rig({ arp: { on: true } }); r.e.message({ t: 'play', on: true }); r.hold(48, 52); r.run(.6); const n = r.ons().length; r.e.message({ t: 'tracks', rev: 1, list: [] }); r.run(1); assert.ok(r.ons().length >= n + 3); });
