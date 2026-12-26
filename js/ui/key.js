/* The key of the jam, which one-finger chords are built from and which says what keys the keyboards show, and what one finger plays on each track. */
import * as box from '../box.js';
import { CHORDS, chordOn, inScale, KEYS, SCALES } from '../harmony.js';
import { hasChords, voicesOf } from '../controls.js';
import { choices, h, pressed } from './dom.js';

/* A sound with one voice plays notes, and has its chords back when the voices are */
export const chordOf = i => voicesOf(box.track(i)) > 1 ? box.track(i).chord : 'single';
export const keyName = (i = null) => { const { key, scale } = box.project(); return `${KEYS[key]} ${SCALES[scale].name.replace(/, .*/, '').toLowerCase()}${i !== null && voicesOf(box.track(i)) > 1 ? `, ${CHORDS[chordOf(i)].name.toLowerCase()}` : ''}`; };
/* The notes one key plays on this track */
export const notesFor = (i, n) => { const { key, scale } = box.project(); return chordOn(n, chordOf(i), key, scale, voicesOf(box.track(i))); };
export const allowed = n => { const { key, scale, lock } = box.project(); return !lock || inScale(n, key, scale); };
/* One or two rows of keys, chosen for this phone. 'auto' takes two when the steps are hidden. */
const ROWS = 'hard.rows'; let rows = null;
export const keyRows = () => { if (!rows) try { rows = localStorage.getItem(ROWS); } catch { /* not kept */ } return rows ||= 'auto'; };
function setRows(v) { rows = v; try { localStorage.setItem(ROWS, v); } catch { /* it lasts until the app is closed */ } box.setClock({}); } // the keyboards look again
/* Changes when a keyboard has to be drawn again */
export const keySignature = () => { const { key, scale, lock } = box.project(); return `${key} ${scale} ${lock} ${keyRows()}`; };

/* i: the track it was opened from, or none for the key alone */
export function keySheet(i = null) {
  const chords = i !== null && hasChords(box.track(i).type), single = chords && voicesOf(box.track(i)) < 2;
  const p = box.project, set = v => { box.setClock(v); show(); };
  const keys = h('div', { class: 'toolgrid six' }, KEYS.map((k, n) => h('button', { type: 'button', onclick: () => set({ key: n }) }, k)));
  const scales = h('div', { class: 'toolgrid two' }, Object.entries(SCALES).map(([id, s]) => h('button', { type: 'button', data: { id }, onclick: () => set({ scale: id }) }, s.name)));
  const lock = h('button', { type: 'button', class: 'flip', onclick: () => { set({ lock: !p().lock }); box.say('Keyboard', p().lock ? 'Only the notes in the key' : 'All notes'); } }, 'Show only the notes in the key');
  const pick = chords ? choices('One finger plays', Object.entries(CHORDS).map(([id, c]) => [id, c.name]), v => { box.setChord(i, v); show(); }) : null;
  const many = choices('Rows of keys', [['auto', 'When there is room'], ['one', 'One'], ['two', 'Two']], v => { setRows(v); show(); });
  const show = () => { many.show(keyRows()); pick?.show(box.track(i)?.chord); [...keys.children].forEach((b, n) => pressed(b, n === p().key)); [...scales.children].forEach(b => pressed(b, b.dataset.id === p().scale)); pressed(lock, p().lock); };
  show(); return { el: h('div', { class: 'tools' }, pick ? [h('h2', {}, 'One finger plays'), pick, single ? h('p', {}, box.track(i).type === 'glod' ? 'This sound plays one note at a time. For chords, set Voices to Poly and turn on all three oscillators.' : 'This sound plays one note at a time. For chords, set Voices to Four.') : null] : null, h('h2', {}, 'Rows of keys'), many, h('h2', {}, 'Key of the jam'), keys, scales, lock), show };
}
