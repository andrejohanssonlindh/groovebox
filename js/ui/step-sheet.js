/* One step up close: what plays there, how long, how hard and how often. */
import * as box from '../box.js';
import { loudness, mostOf, noteName, rowName } from '../controls.js';
import * as P from '../patterns.js';
import { noteFor, padOf, pitchOf } from '../../audio/instruments/sampler.js';
import { choices, h, pressed } from './dom.js';
import { allowed } from './key.js';
import { makeKeyboard } from './keyboard.js';

export const GHOST = .5; // how far down the level of a ghost note is, next to the others
export const isGhost = (i, step, level) => { const v = step?.k?.[level]; return v !== undefined && v < box.track(i).patch[level] * .8; };

/* sound: the drum or pad, or null on a synth, where a step can hold several notes. setKnobs() leads to the knobs of this step, more() to choosing others along with it. */
export function stepSheet(i, step, sound, setKnobs, more) {
  const { type, colour } = box.track(i), slot = box.slotOf(i), synth = sound === null, pattern = () => box.track(i)?.variations[slot];
  const notes = () => (pattern()?.steps[step]?.notes || []).filter(x => synth || padOf(x.n) === sound), these = () => notes().map(x => x.n), edit = (label, fn, merge) => { box.editPattern(i, label, fn, merge, slot); show(); };
  const row = (label, options, choose) => { const c = choices(label, options, choose); return Object.assign(h('div', { class: 'choice' }, h('span', {}, label), c), { pick: c.show }); };
  const length = v => {
    const l = +v, had = pattern().bars; // a note longer than the variation makes that longer too
    edit('Length', p => { const q = P.makeRoom(p, step, l, (r, at) => synth ? P.removeNote(r, at, these()) : box.withoutHit(i, r, at, sound, these())); return synth ? P.setSpan(q, step, l) : P.setLength(q, step, these(), l); });
    if (pattern().bars !== had) box.say('Variation', P.lengthName(pattern().steps.length));
  }, hasLength = synth || type === 'sampler';
  const long = hasLength ? row('Steps long', [1, 2, 3, 4, 6, 8, 12].map(n => [n, String(n)]), length) : null, longer = hasLength ? row('Bars long', [[16, '1'], [24, '1½'], [32, '2'], [48, '3'], [64, '4'], [128, '8'], [256, '16']], length) : null;
  const chance = row('Chance', [[1, 'Always'], [.75, '75%'], [.5, '50%'], [.25, '25%']], v => edit('Chance', p => P.setHit(p, step, synth ? null : these(), { c: +v }))), repeat = row('Repeats', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], v => edit('Repeat', p => P.setHit(p, step, synth ? null : these(), { r: +v })));
  const accent = h('button', { type: 'button', class: 'flip', onclick: () => { const on = !notes()[0]?.a; edit('Accent', p => P.setHit(on && ghostly() ? P.clearLocks(p, step, k => k === level) : p, step, synth ? null : these(), { a: on ? 1 : 0 })); } }, 'Accent');
  // A ghost note is a step with a level of its own, well below the rest
  const at = { slot, step, sound }, level = loudness(type, sound), ghostly = () => isGhost(i, box.stepAt(i, at), level);
  const ghost = h('button', { type: 'button', class: 'flip', onclick: () => { const on = !ghostly(); edit('Ghost', p => on ? P.setHit(P.setLock(p, step, level, box.track(i).patch[level] * GHOST), step, synth ? null : these(), { a: 0 }) : P.clearLocks(p, step, k => k === level)); box.tryStep(i, at); } }, 'Ghost');
  const knobs = h('button', { type: 'button', class: 'strong', onclick: () => { document.dispatchEvent(new Event('close-sheet')); setKnobs(); } }), reset = h('button', { type: 'button', onclick: () => { box.clearLocks(i, at); show(); box.say(P.stepName(step), 'Knobs reset'); } }, 'Reset its knobs');
  const remove = h('button', { type: 'button', onclick: () => { edit('Remove', p => synth ? P.setChord(p, step, []) : box.withoutHit(i, p, step, sound, these())); document.dispatchEvent(new Event('close-sheet')); } }, 'Remove');
  const title = h('h2'); let board = null, two = false;
  // One octave, or two rows for a chord that reaches further. An open one can end above the second, which is then a little longer.
  const rowsFor = all => { const low = Math.floor(Math.min(...all) / 12) * 12, top = Math.max(...all); two = type === 'poly' || top > low + 12; return two ? [[low + 12, Math.max(low + 23, top)], [low, low + 11]] : [[low, low + 12]]; };
  if (synth) {
    const only = box.project().lock ? n => allowed(n) || notes().some(x => x.n === n) : null;
    board = makeKeyboard(rowsFor(these()), { slide: false, only, press(n) {
      const has = notes().some(x => x.n === n), span = P.spanAt(pattern(), step); if (has && notes().length === 1) return box.say('The last note', 'Remove takes it away');
      edit(has ? 'Remove note' : 'Note', p => P.setSpan(has ? P.removeNote(p, step, n) : P.addNote(p, step, n, mostOf(box.track(i))), step, span)); if (!has && !box.live.playing) { box.noteOn(i, n); setTimeout(() => box.noteOff(i, n), 200); }
    } });
  }
  const sampler = type === 'sampler', root = sampler ? box.rootOf(i, sound) : 0, keyOf = x => root + pitchOf(x.n);
  if (sampler) { // which notes of the pad play here
    const only = box.project().lock ? n => allowed(n) || n === root || notes().some(x => keyOf(x) === n) : null;
    board = makeKeyboard(rowsFor(notes().map(keyOf)), { slide: false, only, press(k) {
      const n = noteFor(sound, k - root), has = these().includes(n), like = notes()[0]; if (has && notes().length === 1) return box.say('The last note', 'Remove takes it away');
      edit(has ? 'Remove note' : 'Note', p => has ? P.removeNote(p, step, n) : P.setHit(P.addNote(p, step, n, mostOf(box.track(i))), step, n, { a: like.a, c: like.c, r: like.r, ...(like.l && { l: like.l }) })); if (!has && !box.live.playing) { box.noteOn(i, n); setTimeout(() => box.noteOff(i, n), 300); }
    } });
  }
  const show = () => {
    const now = notes(), x = now[0]; title.textContent = `${P.stepName(step)}, ${synth ? now.map(y => noteName(y.n)).join(' ') : box.track(i) && `${rowName(box.track(i), sound)}${now.some(y => pitchOf(y.n)) ? ` ${now.map(y => noteName(keyOf(y))).join(' ')}` : ''}`}`; if (!x) return;
    const l = synth ? P.spanAt(pattern(), step) : x.l || 1; long?.pick(l); longer?.pick(l); chance.pick(x.c); repeat.pick(x.r); pressed(accent, x.a); pressed(ghost, ghostly()); const own = box.locksOf(i, at).length; knobs.textContent = own ? `Its knobs: ${own} set` : 'Set knobs for this step'; reset.hidden = !own; board?.light(new Set(now.map(y => synth ? y.n : keyOf(y))));
  };
  show(); return { el: h('div', { class: `tools hue${colour}` }, title, board ? h('div', { class: `holder${two ? ' two' : ''}` }, board) : null, long, longer, chance, repeat, h('div', { class: 'toolgrid' }, accent, ghost, remove), h('div', { class: 'pairs' }, knobs, reset, h('button', { type: 'button', onclick: () => { document.dispatchEvent(new Event('close-sheet')); more(); } }, 'Choose more steps'))), show };
}
