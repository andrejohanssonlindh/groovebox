/* The performance strip: six effects on the whole mix, alive only while held.
   Slide the finger up or down for more or less; the finger may leave the pad.
   On Glitch, sideways leads to another kind of glitch. It stays on the one used last. */
import * as box from '../box.js';
import { GLITCHES } from '../../audio/effects/glitch.js';
import { buzz, h } from './dom.js';

const REPEATS = [[4, '1 beat'], [2, 'Half a beat'], [1, 'One step'], [.5, 'Half a step']];
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
// up: how far the finger has moved up from where it landed, in pixels. Returns [amount, reading].
const PADS = [
  ['repeat', 'Repeat', up => REPEATS[clamp(1 + Math.round(up / 45), 0, 3)]],
  ['filter', 'Filter', up => { const v = clamp(up / 170 + (up < 0 ? -.3 : .3), -1, 1); return [v, `${v < 0 ? 'Darker' : 'Thinner'} ${Math.round(Math.abs(v) * 100)}%`]; }],
  ['crush', 'Crush', up => { const v = clamp(.5 + up / 200, .1, 1); return [v, `${Math.round(v * 100)}%`]; }],
  ['throw', 'Throw', up => { const v = clamp(.7 + up / 250, .2, 1); return [v, `${Math.round(v * 100)}%`]; }],
  ['glitch', 'Glitch', up => { const v = clamp(.5 + up / 200, 0, 1); return [v, `${GLITCHES[kind]} ${Math.round(v * 100)}%`]; }],
  ['drop', 'Drop', () => [1, 'Silence']]
];
const ASIDE = 44; let kind = 0; // how far to the side the next kind is

export function makeStrip() {
  const letGo = [];
  const pads = PADS.map(([name, label, read]) => {
    const small = name === 'glitch' ? h('small', {}, GLITCHES[kind]) : null, pad = h('button', { type: 'button', class: name }, label, small); let id = null, y = 0, x = 0, was = 0, last = null;
    const to = up => { const [amount, text] = read(up); if (amount === last && was === kind) return; was = kind; if (name === 'repeat' && last !== null) buzz(6); last = amount; box.perform(name, amount, kind); box.say(label, text); };
    const aside = by => { const n = Math.trunc(by / ASIDE); if (!small || !n) return; x += n * ASIDE; kind = ((kind + n) % GLITCHES.length + GLITCHES.length) % GLITCHES.length; small.textContent = GLITCHES[kind]; buzz(6); };
    const start = at => { y = at; pad.classList.add('held'); buzz(8); to(0); };
    const stop = () => { if (last === null) return; last = null; id = null; pad.classList.remove('held'); box.perform(name, null); };
    pad.onpointerdown = e => { if (id !== null) return; id = e.pointerId; pad.setPointerCapture(id); x = e.clientX; start(e.clientY); };
    pad.onpointermove = e => { if (e.pointerId === id) { aside(e.clientX - x); to(y - e.clientY); } };
    pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = e => { if (e.pointerId === id) stop(); };
    pad.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && last === null) { e.preventDefault(); start(0); } };
    pad.onkeyup = pad.onblur = stop;
    letGo.push(stop); return pad;
  });
  const el = h('div', { class: 'strip', role: 'group', 'aria-label': 'Hold for an effect' }, pads);
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo.forEach(f => f()); }); // never leave an effect stuck
  return { el, letGo: () => letGo.forEach(f => f()) };
}
