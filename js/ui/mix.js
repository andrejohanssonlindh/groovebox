/* Mix: everything that belongs to the whole jam. Levels first, then each effect with what it does, its knobs, and how much of each track goes in. */
import * as box from '../box.js';
import { EFFECTS, percent } from '../controls.js';
import { EFFECT_DEFAULTS, MIX_DEFAULTS } from '../patches.js';
import { buzz, h, pressed } from './dom.js';
import { makeKnob } from './knob.js';
import { makeSlider } from './slider.js';

const AGES = v => v < .05 ? 'Factory fresh' : v < .35 ? 'Well kept' : v < .65 ? 'Played in' : v < .88 ? 'Tired' : 'Needs service';
// name, what it does, its own controls, and what the amount for each track is called (none: it works on the mix as a whole)
const UNITS = [
  ['delay', 'Echo', 'Repeats what you play, in time with the beat.', ['delay.time', 'delay.repeats', 'delay.tone', 'delay.wobble'], 'How much of each track echoes'],
  ['reverb', 'Reverb', 'Puts the sound in a room.', ['reverb.type', 'reverb.decay', 'reverb.tone'], 'How far into the room each track is'],
  ['drive', 'Drive', 'Makes a track rougher and thicker.', [], 'How hard each track is driven'],
  ['duck', 'Duck', 'Each time a kick drum plays, the other sounds dip and swell back. Turn a track up here to make it pump.', ['duck.length'], 'How far each track dips'],
  ['glue', 'Glue', 'Squeezes the whole mix together, so it moves as one.', ['glue'], ''],
  ['tape', 'Tape', 'Rounds off and warms up the whole mix.', ['tape'], '']
];

export function makeMix() {
  const parts = [], { tracks } = box.project(), add = el => { parts.push(el); return el; };
  const slider = (i, key, what) => { const el = add(makeSlider({ label: box.titleOf(i) + (key === 'duck' && tracks[i].type === 'drums' ? ', not the kick' : ''), name: `${box.titleOf(i)} ${what.toLowerCase()}`, read: percent, get: () => box.track(i) ? box.amount(i, key) : 0, set: v => box.setAmount(i, key, v), reset: () => box.track(i).type === 'drums' && key !== 'level' ? box.amountDefault(key) : MIX_DEFAULTS[box.track(i).type][key], say: box.say })); el.classList.add(`hue${tracks[i].colour}`); return el; };
  const control = k => {
    const c = EFFECTS[k], get = () => box.project().effects[k];
    if (c.kind === 'knob') return add(makeKnob({ ...c, get, set: v => box.setEffect(k, v), reset: () => EFFECT_DEFAULTS[k], say: box.say }));
    const value = h('b'), el = h('button', { type: 'button', class: 'pick', onclick: () => { const v = (get() + 1) % c.options.length; box.setEffect(k, v); box.say(c.label, c.read(v)); } }, h('span', {}, c.label), value); el.show = () => { value.textContent = c.read(get()); }; return add(el);
  };
  const letGo = [];
  const hear = (key, name) => {
    const b = h('button', { type: 'button', class: 'hear' }, 'Hold to hear it'); let id = null;
    const stop = () => { if (id === null) return; id = null; b.classList.remove('held'); box.audition(key, false); }; letGo.push(stop);
    const start = by => { if (id !== null) return; id = by; b.classList.add('held'); buzz(8); box.audition(key, true); box.say(name, key === 'duck' && !tracks.some(t => t.type === 'drums') ? 'Add drums first: it follows the kick' : 'Far up, while you hold'); };
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); start(e.pointerId); }; b.onpointerup = b.onpointercancel = e => { if (e.pointerId === id) stop(); };
    b.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(-1); } }; b.onkeyup = b.onblur = stop; return b;
  };
  const into = (key, what) => tracks.map((_, i) => slider(i, key, what));
  const compare = add(h('button', { type: 'button', class: 'flip compare', onclick: () => { box.setPlain(!box.live.plain); box.say('Effects', box.live.plain ? 'Off' : 'On'); } })); compare.show = () => { compare.textContent = box.live.plain ? 'All effects are off. Tap to bring them back' : 'Turn all effects off to compare'; pressed(compare, box.live.plain); };
  const age = add(makeKnob({ label: 'Age', read: AGES, get: () => box.project().age, set: v => box.setClock({ age: v }), reset: () => .4, say: box.say }));
  const card = (title, about, ...rest) => h('section', { class: 'unit' }, h('header', {}, h('div', {}, h('h3', {}, title), h('p', {}, about)), rest.shift()), rest);
  const el = h('div', { class: 'view mixer' },
    tracks.length ? card('Level', 'How loud each track is.', null, h('div', { class: 'sliders' }, into('level', 'Level'))) : h('p', {}, 'Tracks you add show up here, with how loud each one is and which effects it goes through.'),
    UNITS.map(([key, title, about, knobs, amounts]) => card(title, about, hear(key, title), knobs.length ? h('div', { class: 'knobs' }, knobs.map(control)) : null, amounts && tracks.length ? [h('p', { class: 'small' }, amounts), h('div', { class: 'sliders' }, into(key, title))] : null)),
    card('Age', 'How worn the whole box is: drifting pitch, uneven hits, leaking sound.', age), compare);
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo.forEach(f => f()); });
  const show = () => parts.forEach(p => p.show());
  return { el, show, hide: () => letGo.forEach(f => f()), update(what) { if (['mix', 'effects', 'clock', 'patch'].includes(what)) show(); } };
}
