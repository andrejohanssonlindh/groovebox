/* The LFO of one knob. It is there as soon as it moves the knob at all, and gone when the distance is back at zero. */
import * as box from '../box.js';
import { lfoHertz, reachOf, SHAPES, spanOf, SPANS } from '../../audio/lfo.js';
import { canWave, controlOf, CONTROLS, fullName, groupOf, MIX_CONTROLS } from '../controls.js';
import { choices, h, pressed } from './dom.js';
import { makeSlider } from './slider.js';

const LASTS = { 128: '8 bars', 64: '4 bars', 32: '2 bars', 16: '1 bar', 8: '2 beats', 6: '6 steps', 4: '1 beat', 3: '3 steps', 2: '2 steps', 1: '1 step' };
const hertz = v => { const f = lfoHertz(v); return f < .2 ? `${(1 / f).toFixed(0)} s each` : `${f.toFixed(1)} Hz`; };
const NEW = { shape: 0, rate: SPANS.indexOf(16) / (SPANS.length - 1), depth: 0, sync: true, again: false }; // one bar

export function lfoSheet(i, name) {
  const { type, colour } = box.track(i), c = controlOf(type, name); let l = { ...NEW, ...box.lfoOf(i, name) };
  const put = (values, merge) => { const was = l; l = { ...l, ...values }; if (!box.setLfo(i, name, l.depth > .01 ? l : null, merge)) l = was; show(); };
  const far = makeSlider({ label: 'How far', read: v => v > .01 ? `±${Math.max(1, Math.round(reachOf(v) * 100))}%` : 'Off', get: () => l.depth, set: v => put({ depth: v }, 'depth'), reset: () => 0, say: box.say });
  const fast = makeSlider({ label: 'How fast', read: v => l.sync ? LASTS[spanOf(v)] : hertz(v), get: () => l.rate, set: v => put({ rate: v }, 'rate'), reset: () => NEW.rate, say: box.say });
  const shape = choices('Shape', SHAPES.map((s, k) => [k, s]), v => put({ shape: +v }));
  const flip = (label, key) => { const b = h('button', { type: 'button', class: 'flip', onclick: () => put({ [key]: !l[key] }) }, label); b.show = () => pressed(b, l[key]); return b; };
  const sync = flip('In time with the beat', 'sync'), again = flip('Start over at each note', 'again'), about = h('p', { class: 'about' });
  function show() {
    const t = box.track(i); if (!t || t.type !== type) return; const now = box.lfoOf(i, name); if (now) l = { ...now }; else if (l.depth > .01) l = { ...l, depth: 0 }; // undone meanwhile
    far.show(); fast.show(); shape.show(l.shape); sync.show(); again.show();
    const at = name.startsWith('mix.') ? t[name.slice(4)] : t.patch[name], by = reachOf(l.depth) * (c.high - c.low), end = d => c.read(Math.max(c.low, Math.min(c.high, at + d)));
    about.textContent = now ? `Moves between ${end(-by)} and ${end(by)}. One wave: ${l.sync ? LASTS[spanOf(l.rate)] : hertz(l.rate).replace(' each', '')}.` : 'Drag “How far” to the right to start it.';
  }
  show();
  return { el: h('div', { class: `tools lfo hue${colour}` }, h('h2', {}, `LFO on ${fullName(c)}`), about, far, fast, shape, h('div', { class: 'toolgrid two' }, sync, again)), show };
}

/* Every knob that can have one, for those that are not a dial on the page, such as where a sound starts */
export function lfoPicker(i, sound, openSheet) {
  const { type, colour } = box.track(i), group = groupOf(type, sound), names = [...Object.keys(CONTROLS[type]).filter(k => k.startsWith(group)), ...Object.keys(MIX_CONTROLS)].filter(k => canWave(type, k));
  const button = k => { const b = h('button', { type: 'button', onclick: () => openSheet(lfoSheet(i, k)) }, controlOf(type, k).label); pressed(b, box.lfoOf(i, k)); return b; }, grid = list => h('div', { class: 'toolgrid' }, list.map(button));
  return { el: h('div', { class: `tools hue${colour}` }, h('h2', {}, 'LFO on which knob?'), grid(names.filter(k => !k.startsWith('mix.'))), h('h3', {}, 'The whole track'), grid(names.filter(k => k.startsWith('mix.')))) };
}
