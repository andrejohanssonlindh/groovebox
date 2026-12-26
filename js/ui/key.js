/* The key of the jam and the arp of a track. The key is what one-finger chords are built from, and it says what keys the keyboards show; what one finger plays belongs to each track. */
import * as box from '../box.js';
import { ARP_NAMES, ARP_TIMES, CHORDS, chordOn, inScale, KEYS, SCALES } from '../harmony.js';
import { hasChords, voicesOf } from '../controls.js';
import { choices, h, pressed } from './dom.js';

/* A sound with one voice plays notes, and has its chords back when the voices are */
export const chordOf = i => voicesOf(box.track(i)) > 1 ? box.track(i).chord : 'single';
/* pad: the one that is on the keys, on a sampler */
export const keyName = (i = null, pad = null) => { const { key, scale } = box.project(); return `${KEYS[key]} ${SCALES[scale].name.replace(/, .*/, '').toLowerCase()}${i !== null && box.hasArp(i, pad) ? ', arp' : i !== null && voicesOf(box.track(i)) > 1 ? `, ${CHORDS[chordOf(i)].name.toLowerCase()}` : ''}`; };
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
export function keySheet(i = null, pad = null) {
  const chords = i !== null && hasChords(box.track(i).type);
  const p = box.project, set = v => { box.setClock(v); show(); };
  const keys = h('div', { class: 'toolgrid six' }, KEYS.map((k, n) => h('button', { type: 'button', onclick: () => set({ key: n }) }, k)));
  const scales = h('div', { class: 'toolgrid two' }, Object.entries(SCALES).map(([id, s]) => h('button', { type: 'button', data: { id }, onclick: () => set({ scale: id }) }, s.name)));
  const lock = h('button', { type: 'button', class: 'flip', onclick: () => { set({ lock: !p().lock }); box.say('Keyboard', p().lock ? 'Only the notes in the key' : 'All notes'); } }, 'Show only the notes in the key');
  const pick = chords ? choices('One finger plays', Object.entries(CHORDS).map(([id, c]) => [id, c.name]), v => { box.setChord(i, v); show(); }) : null;
  const many = choices('Rows of keys', [['auto', 'When there is room'], ['one', 'One'], ['two', 'Two']], v => { setRows(v); show(); });
  const arp = !chords ? null : h('div', { class: 'toolgrid' }, [['off', 'Off'], ...Object.entries(ARP_NAMES)].map(([id, name]) => h('button', { type: 'button', data: { id }, onclick: () => { box.setArp(i, id === 'off' ? { on: false } : { on: true, way: id, ...(pad !== null && { pad }) }); box.say('Arp', name); show(); } }, name)));
  const speed = chords ? h('div', { class: 'toolgrid four' }, ARP_TIMES.map((name, n) => h('button', { type: 'button', onclick: () => { box.setArp(i, { speed: n }); box.say('A note every', name); show(); } }, name))) : null;
  const octaves = chords ? choices('Octaves', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], v => { box.setArp(i, { octaves: +v }); box.say('Octaves', v); show(); }) : null, more = chords ? h('div', { class: 'tools' }, h('h3', {}, 'A note every'), speed, h('h3', {}, 'Octaves'), octaves) : null;
  const one = chords ? h('p') : null, showArp = () => {
    const now = box.arpOf(i), on = box.hasArp(i, pad); [...arp.children].forEach(b => pressed(b, b.dataset.id === (on ? now.way : 'off'))); [...speed.children].forEach((b, n) => pressed(b, n === now.speed)); octaves.show(now.octaves); more.hidden = !on;
    one.hidden = voicesOf(box.track(i)) > 1; one.textContent = `This sound plays one note at a time. The arp plays a chord note by note${{ glod: '. To hear it whole, set Voices to Poly and turn on all three oscillators', veck: '. To hear it whole, set Voices to Four' }[box.track(i).type] || ''}.`;
  };
  const show = () => { if (i !== null && !box.track(i)) return; if (chords) showArp(); many.show(keyRows()); pick?.show(box.track(i)?.chord); [...keys.children].forEach((b, n) => pressed(b, n === p().key)); [...scales.children].forEach(b => pressed(b, b.dataset.id === p().scale)); pressed(lock, p().lock); };
  show(); return { el: h('div', { class: 'tools' }, chords ? [h('h2', {}, 'One finger plays'), pick, one, h('h2', {}, 'Arp'), arp, more] : null, h('h2', {}, 'Rows of keys'), many, h('h2', {}, 'Key of the jam'), keys, scales, lock), show };
}
