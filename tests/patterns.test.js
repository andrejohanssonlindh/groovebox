import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/patterns.js';
import { newProject } from '../js/patches.js';
import { Store } from '../js/store.js';

const notes = p => p.steps.map(s => s.notes.map(x => x.n).join('+') + (s.tie ? '~' : ''));
const starter = () => newProject(true).tracks[1].variations[0];

test('tools never change the pattern they are given', () => {
  const p = P.setMotion(starter(), 'cut', 3, .5), before = JSON.stringify(p), low = () => .1;
  for (const fn of [q => P.addNote(q, 1, 60), q => P.removeNote(q, 0, 45), q => P.holdNote(q, 0, 45, 4), q => P.toggleAccent(q, 0), q => P.nextChance(q, 0), q => P.nextRepeat(q, 0), q => P.toggleTie(q, 1), q => P.setMotion(q, 'cut', 0, 1), q => P.clearMotion(q), q => P.setBars(q, 4), q => P.shift(q, 1), q => P.thin(q, low), q => P.stir(q, false, low), q => P.stir(q, true, low)]) { fn(p); assert.equal(JSON.stringify(p), before); }
});
test('shifting right then left gives the same pattern, movement included', () => { const p = starter(); assert.deepEqual(P.shift(P.shift(p, 1), -1), p); assert.equal(P.shift(p, 1).steps[1].notes[0].n, 45); });
test('a longer length repeats, a shorter one keeps the start', () => { const p = starter(), q = P.setBars(p, 4); assert.equal(q.steps.length, 64); assert.equal(q.motion.cut.length, 64); assert.deepEqual(q.steps[48], p.steps[0]); assert.deepEqual(P.setBars(q, 1), p); });
test('a held note ties the steps after it and stops before a full lap', () => { const p = P.holdNote(P.addNote(null, 14, 50), 14, 50, 99); assert.equal(notes(p)[14], '50'); assert.equal(notes(p)[13], '50~'); assert.equal(notes(p)[15], '50~'); });
test('a tie takes the note before it, and nothing when there is none', () => { const p = P.toggleTie(P.addNote(null, 0, 50), 1); assert.equal(notes(p)[1], '50~'); assert.equal(notes(P.toggleTie(p, 9))[9], ''); });
test('thin out always removes something and spares accents', () => { const p = P.toggleAccent(starter(), 3), q = P.thin(p, () => .99); assert.ok(q.steps.flatMap(s => s.notes).length < p.steps.flatMap(s => s.notes).length); assert.equal(P.thin(p, () => 0).steps[3].notes.length, 1); });

test('a note moves as long as it was, with all that was set for it, also over the end', () => {
  let p = P.setSpan(P.setHit(P.addNote(P.addNote(P.blank(2), 4, 50), 4, 53), 4, null, { a: 1, c: .5, r: 2 }), 4, 3); p = P.setLock(p, 4, 'cut', .2); const before = JSON.stringify(p);
  assert.equal(P.headOf(p, 6), 4); assert.equal(P.headOf(p, 4), 4); assert.equal(P.headOf(p, 9), 9);
  const q = P.moveNote(p, 4, 31); assert.equal(JSON.stringify(p), before); assert.deepEqual(q.steps[31], p.steps[4]); assert.deepEqual([q.steps[0], q.steps[1]], [p.steps[5], p.steps[6]]); assert.equal(q.steps.filter(s => s.notes.length).length, 3);
  assert.deepEqual(P.moveNote(q, 31, 4), p); assert.equal(P.spanAt(P.moveNote(p, 4, 5), 5), 3, 'onto itself'); assert.deepEqual(P.moveNote(p, 4, 4), p); assert.deepEqual(P.moveNote(p, 9, 2), p);
});
test('a note that lands in a long one ends it there and leaves nothing behind', () => {
  const p = P.addNote(P.setSpan(P.addNote(P.blank(), 0, 40), 0, 8), 12, 60);
  assert.deepEqual(notes(P.moveNote(p, 12, 3)).slice(0, 13), ['40', '40~', '40~', '60', ...Array(9).fill('')]); assert.deepEqual(notes(P.moveNote(p, 12, 0)), ['60', ...Array(15).fill('')]);
  const lap = P.setSpan(P.addNote(P.blank(), 2, 40), 2, 16); assert.equal(P.spanAt(P.moveNote(lap, 2, 9), 9), 16);
});
test('a drum moves alone, with its own knobs, and takes the place of the same drum', () => {
  let p = [[0, 0], [0, 3], [5, 0], [5, 1]].reduce((q, [s, n]) => P.addNote(q, s, n), P.blank(2)); p = P.setHit(P.setLock(P.setLock(p, 0, 'kick.level', .3), 0, 'closed.level', .4), 0, 0, { a: 1 }); p = P.setLock(P.setLock(p, 5, 'kick.tune', .9), 5, 'snare.level', .1);
  const go = to => P.moveHit(p, 0, to, n => n === 0, k => k.startsWith('kick.')), q = go(5); assert.deepEqual(notes(q).slice(0, 6), ['3', '', '', '', '', '1+0']); assert.equal(q.steps[5].notes[1].a, 1);
  assert.deepEqual(q.steps[0].k, { 'closed.level': .4 }); assert.deepEqual(q.steps[5].k, { 'snare.level': .1, 'kick.level': .3 }); assert.deepEqual(go(30).steps[30].k, { 'kick.level': .3 });
});

test('undo and redo walk through every change', () => {
  const s = new Store(), states = [JSON.stringify(s.project)];
  const fn = [P.shift, (p) => P.addNote(p, 1, 60), () => null, p => P.addNote(p, 2, 61)];
  fn.forEach((f, i) => { s.change(`c${i}`, [{ kind: 'variation', track: 1, slot: 0, value: f(s.project.tracks[1].variations[0], 1) }]); states.push(JSON.stringify(s.project)); });
  s.change('patch', [{ kind: 'patch', track: 1, value: { values: { ...s.project.tracks[1].patch, cut: 1 }, name: 'x' } }]); states.push(JSON.stringify(s.project));
  s.change('new', [{ kind: 'project', value: newProject() }]); states.push(JSON.stringify(s.project));
  for (let i = states.length - 2; i >= 0; i--) { assert.ok(s.undo()); assert.equal(JSON.stringify(s.project), states[i]); }
  assert.equal(s.undo(), null);
  for (let i = 1; i < states.length; i++) { s.redo(); assert.equal(JSON.stringify(s.project), states[i]); }
});
test('one gesture is one undo', () => {
  const s = new Store(), was = s.project.tracks[1].patch.cut;
  for (let i = 0; i < 20; i++) s.change('Cutoff', [{ kind: 'patch', track: 1, value: { values: { ...s.project.tracks[1].patch, cut: i / 20 }, name: 'x' } }], 'patch 1 cut');
  s.undo(); assert.equal(s.project.tracks[1].patch.cut, was);
});
