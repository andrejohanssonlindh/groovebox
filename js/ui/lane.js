/* The recorded movement of one knob, step by step. Draw over it to change it. */
import * as box from '../box.js';
import { CONTROLS, fullName } from '../controls.js';
import * as P from '../patterns.js';
import { h } from './dom.js';

export function laneSheet(i, name) {
  const c = CONTROLS[box.track(i).type][name], slot = box.slotOf(i), pattern = () => box.track(i)?.variations[slot], count = (pattern()?.bars || 1) * 16;
  const bars = Array.from({ length: count }, () => h('i')), area = h('div', { class: 'lane', role: 'img', 'aria-label': 'Movement by step' }, bars); area.style.setProperty('--steps', count); area.classList.toggle('long', count > 16);
  let last = null, stroke = 0;
  const draw = e => {
    const r = area.getBoundingClientRect(), x = Math.max(0, Math.min(count - 1, Math.floor((e.clientX - r.left) / r.width * count))), v = c.low + (c.high - c.low) * Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    const from = last ?? { x, v }, d = Math.sign(x - from.x) || 1; // fill in the steps a fast finger jumped over
    box.editPattern(i, 'Knob movement', p => { for (let k = from.x; ; k += d) { const q = k === x ? 1 : (k - from.x) / (x - from.x); p = P.setMotion(p, name, k, from.v + (v - from.v) * q); if (k === x) return p; } }, `draw ${stroke}`, slot);
    last = { x, v }; box.say(fullName(c), c.read(v)); show();
  };
  area.onpointerdown = e => { area.setPointerCapture(e.pointerId); last = null; stroke = Date.now(); draw(e); };
  area.onpointermove = e => { if (area.hasPointerCapture(e.pointerId)) draw(e); };
  const show = () => { if (!box.track(i)) return; const values = pattern()?.motion[name], rest = box.track(i).patch[name]; bars.forEach((b, k) => { const v = values?.[k]; b.style.height = `${((v ?? rest) - c.low) / (c.high - c.low) * 100}%`; b.classList.toggle('set', v !== null && v !== undefined); }); };
  show();
  return { el: h('div', { class: `tools hue${box.track(i).colour}` }, h('h2', {}, `${fullName(c)}, variation ${P.LETTERS[slot]}`), h('p', {}, 'Draw with a finger. Grey steps follow the knob.'), area, h('button', { type: 'button', onclick: () => { box.editPattern(i, 'Remove movement', p => P.clearMotion(p, name), null, slot); show(); document.dispatchEvent(new Event('close-sheet')); } }, 'Remove this movement')), show };
}
