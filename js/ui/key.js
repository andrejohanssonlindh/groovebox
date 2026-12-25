/* The key of the jam: what one-finger chords are built from, and which keys the keyboards show. */
import * as box from '../box.js';
import { chordOn, inScale, KEYS, SCALES } from '../harmony.js';
import { h, pressed } from './dom.js';

export const keyName = () => { const { key, scale } = box.project(); return `${KEYS[key]} ${SCALES[scale].name.replace(/, .*/, '').toLowerCase()}`; };
/* The notes one key plays on this track */
export const notesFor = (i, n) => { const { key, scale, chord } = box.project(); return box.track(i).type === 'poly' ? chordOn(n, chord, key, scale) : [n]; };
export const allowed = n => { const { key, scale, lock } = box.project(); return !lock || inScale(n, key, scale); };
/* Changes when a keyboard has to be drawn again */
export const keySignature = () => { const { key, scale, lock, chord } = box.project(); return `${key} ${scale} ${lock} ${chord}`; };

export function keySheet() {
  const p = box.project, set = v => { box.setClock(v); show(); };
  const keys = h('div', { class: 'toolgrid six' }, KEYS.map((k, n) => h('button', { type: 'button', onclick: () => set({ key: n }) }, k)));
  const scales = h('div', { class: 'toolgrid two' }, Object.entries(SCALES).map(([id, s]) => h('button', { type: 'button', data: { id }, onclick: () => set({ scale: id }) }, s.name)));
  const lock = h('button', { type: 'button', class: 'flip', onclick: () => { set({ lock: !p().lock }); box.say('Keyboard', p().lock ? 'Only the notes in the key' : 'All notes'); } }, 'Show only the notes in the key');
  const show = () => { [...keys.children].forEach((b, n) => pressed(b, n === p().key)); [...scales.children].forEach(b => pressed(b, b.dataset.id === p().scale)); pressed(lock, p().lock); };
  show(); return { el: h('div', { class: 'tools' }, h('h2', {}, 'Key'), keys, scales, lock), show };
}
