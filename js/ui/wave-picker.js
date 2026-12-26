/* A small sheet over everything else, to pick one of the designed waves by its name and shape */
import * as box from '../box.js';
import { waveOf } from '../waves.js';
import { h } from './dom.js';
import { designer } from './designer.js';
import { drawWave } from './wave-art.js';

let open = null;
/* Says whether there was one to close */
export function closePicker() { if (!open) return false; open.remove(); open = null; return true; }

/* choose(id) is told what was picked, or made in the designer from here. after(): where to go once the designer has saved it.
   With load, picking only opens a wave in the designer, and there is no way to make a new one here. */
export function openPicker({ title, now = null, choose, openSheet, after = null, load = false }) {
  closePicker(); const mine = waveOf(now), design = wave => { closePicker(); openSheet(designer(openSheet, { wave, choose, title, after })); };
  const tiles = box.waves().map(w => { const art = h('canvas', { 'aria-hidden': 'true' }), b = h('button', { type: 'button', class: 'wavetile', 'aria-pressed': w.id === now, onclick: () => { closePicker(); choose(w.id); } }, art, h('span', {}, w.name)); b.draw = () => drawWave(art, w); return b; });
  const card = h('div', { class: 'pickcard', role: 'dialog', 'aria-label': title }, h('h2', {}, title),
    tiles.length ? h('div', { class: 'wavetiles' }, tiles) : h('p', {}, 'No waves of your own yet. Make the first one.'),
    h('div', { class: 'pairs' }, load ? null : h('button', { type: 'button', class: 'strong', onclick: () => design(null) }, 'New wave'), mine && !load ? h('button', { type: 'button', onclick: () => design(mine) }, `Change ${mine.name}`) : null, h('button', { type: 'button', onclick: closePicker }, 'Close')));
  open = h('div', { class: 'pickover', onclick: e => { if (e.target === open) closePicker(); } }, card); document.querySelector('#box').append(open);
  for (const t of tiles) t.draw(); tiles.find(t => t.getAttribute('aria-pressed') === 'true')?.scrollIntoView({ block: 'nearest' });
}
