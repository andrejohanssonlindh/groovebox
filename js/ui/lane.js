/* The recorded movement of one knob, step by step. Draw over it to change it. */
import * as box from '../box.js';
import { CONTROLS, fullName } from '../controls.js';
import * as P from '../patterns.js';
import { choices, h } from './dom.js';

const VIEW = 64; // more steps than this side by side are too thin for a finger
const EDGE = 6; // the padding of .lane

export function laneSheet(i, name) {
  const c = CONTROLS[box.track(i).type][name], slot = box.slotOf(i), pattern = () => box.track(i)?.variations[slot], count = (pattern()?.bars || 1) * 16;
  const area = h('div', { class: 'lane', role: 'img', 'aria-label': 'Movement by step' }); let bars = [], first = 0; // what is seen: up to four bars, from step `first`
  const parts = count > VIEW ? choices('Bars', Array.from({ length: Math.ceil(count / VIEW) }, (_, k) => [k * VIEW, `${k * 4 + 1}–${Math.min(count / 16, k * 4 + 4)}`]), v => { look(v); show(); }) : null;
  const look = from => { first = from; bars = Array.from({ length: Math.min(VIEW, count - first) }, () => h('i')); area.replaceChildren(...bars); area.style.setProperty('--steps', bars.length); area.classList.toggle('long', bars.length > 16); parts?.show(first); };
  let last = null, stroke = 0;
  const draw = e => {
    const r = area.getBoundingClientRect(), x = first + Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left - EDGE) / (r.width - EDGE * 2) * bars.length))), v = c.low + (c.high - c.low) * Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    const from = last ?? { x, v }, d = Math.sign(x - from.x) || 1; // fill in the steps a fast finger jumped over
    box.editPattern(i, 'Knob movement', p => { for (let k = from.x; ; k += d) { const q = k === x ? 1 : (k - from.x) / (x - from.x); p = P.setMotion(p, name, k, from.v + (v - from.v) * q); if (k === x) return p; } }, `draw ${stroke}`, slot);
    last = { x, v }; box.say(fullName(c), c.read(v)); show();
  };
  area.onpointerdown = e => { area.setPointerCapture(e.pointerId); last = null; stroke = Date.now(); draw(e); };
  area.onpointermove = e => { if (area.hasPointerCapture(e.pointerId)) draw(e); };
  const show = () => { if (!box.track(i)) return; const values = pattern()?.motion[name], rest = box.track(i).patch[name]; bars.forEach((b, k) => { const v = values?.[first + k]; b.style.height = `${((v ?? rest) - c.low) / (c.high - c.low) * 100}%`; b.classList.toggle('set', v !== null && v !== undefined); }); };
  look(box.live.playing ? Math.floor(Math.max(0, box.live.steps[i]) / VIEW) * VIEW : 0); show();
  return { el: h('div', { class: `tools hue${box.track(i).colour}` }, h('h2', {}, `${fullName(c)}, variation ${P.LETTERS[slot]}`), h('p', {}, 'Draw with a finger. Grey steps follow the knob.'), parts, area, h('button', { type: 'button', onclick: () => { box.editPattern(i, 'Remove movement', p => P.clearMotion(p, name), null, slot); show(); document.dispatchEvent(new Event('close-sheet')); } }, 'Remove this movement')), show };
}
