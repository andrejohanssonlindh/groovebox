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
