/* Mix: everything that belongs to the whole jam. Levels first, then each effect. A part folds open on its name,
   and then shows what it does, its settings, and how much of each track goes in. What is open stays open. */
import * as box from '../box.js';
import { canWave, EFFECTS, percent } from '../controls.js';
import { EFFECT_DEFAULTS, MIX_DEFAULTS } from '../patches.js';
import { buzz, choices, h, pressed } from './dom.js';
import { makeKnob } from './knob.js';
import { lfoPicker, lfoSheet } from './lfo-sheet.js';
import { makeSlider } from './slider.js';

const read = (effects, k) => EFFECTS[k].read(effects[k]);
const AGES = v => v < .05 ? 'Factory fresh' : v < .35 ? 'Well kept' : v < .65 ? 'Played in' : v < .88 ? 'Tired' : 'Needs service';
// name, what it does, its own controls, what the amount for each track is called (none: it works on the mix as a whole), and how it stands while folded
const UNITS = [
  ['delay', 'Echo', 'Repeats what you play, in time with the beat.', ['delay.way', 'delay.time', 'delay.free', 'delay.repeats', 'delay.tone', 'delay.thin', 'delay.wobble', 'delay.dirt', 'delay.width', 'delay.room', 'delay.duck'], 'How much of each track echoes', e => `${read(e, e['delay.way'] ? 'delay.free' : 'delay.time')}, ${read(e, 'delay.repeats')} repeats`],
  ['reverb', 'Reverb', 'Puts the sound in a room.', ['reverb.type', 'reverb.decay', 'reverb.tone', 'reverb.wait', 'reverb.thin', 'reverb.width', 'reverb.duck'], 'How far into the room each track is', e => `${read(e, 'reverb.type')}, ${read(e, 'reverb.decay')} long`],
  ['glitch', 'Glitch', 'Grabs what just played and breaks it up, on steps picked by chance.', ['glitch.mode', 'glitch.often', 'glitch.lasts', 'glitch.piece', 'glitch.pitch', 'glitch.echo'], 'How much of each track goes through it', e => `${read(e, 'glitch.mode')}, ${read(e, 'glitch.often').toLowerCase()}`],
  ['drive', 'Drive', 'Makes a track rougher and thicker.', ['drive.kind', 'drive.tone'], 'How hard each track is driven', e => read(e, 'drive.kind')],
  ['duck', 'Duck', 'Each time a kick drum plays, the other sounds dip and swell back. Turn a track up here to make it pump. It can follow the beat too, without any drums.', ['duck.from', 'duck.length', 'duck.stay', 'duck.wet'], 'How far each track dips', e => `Follows the ${read(e, 'duck.from').toLowerCase()}`],
  ['glue', 'Glue', 'Squeezes the whole mix together, so it moves as one.', ['glue', 'glue.bite', 'glue.rest', 'glue.bass'], '', e => read(e, 'glue')],
  ['tape', 'Tape', 'Rounds off and warms up the whole mix.', ['tape', 'tape.soft', 'tape.body', 'tape.wow'], '', e => read(e, 'tape')]
];
// Settings that only count while another one stands a certain way
const ONLY = { 'delay.time': e => !e['delay.way'], 'delay.free': e => e['delay.way'] };
const KINDS = ['The same bit, over and over.', 'Bits of the last bar, in the wrong order.', 'What just played, backwards.', 'Slows down to a halt, like a record under a hand.', 'A scratched disc that hangs, then jumps on.', 'Scattered grains, some of them high, low or turned round.', 'Cuts holes in time with the beat.', 'A bad connection: crushed, then gone, then back.', 'A different one every time.'];

const KEY = 'hard.mix'; let opened = null;
const open = () => { if (!opened) { try { opened = new Set(JSON.parse(localStorage.getItem(KEY)) || ['level']); } catch { opened = new Set(['level']); } } return opened; };
const fold = (key, on) => { open()[on ? 'add' : 'delete'](key); try { localStorage.setItem(KEY, JSON.stringify([...opened])); } catch { /* it lasts until the app is closed */ } };

export function makeMix(openSheet) {
  const holdFor = (i, name) => () => openSheet(lfoSheet(i, name, openSheet)); // holding a knob or an amount leads to its LFO
  const parts = [], { tracks } = box.project(), add = el => { parts.push(el); return el; };
  const slider = (i, key, what) => { const el = add(makeSlider({ label: box.titleOf(i) + (key === 'duck' && tracks[i].type === 'drums' ? ', not the kick' : ''), name: `${box.titleOf(i)} ${what.toLowerCase()}`, read: percent, get: () => box.track(i) ? box.amount(i, key) : 0, set: v => box.setAmount(i, key, v), reset: () => box.track(i).type === 'drums' && key !== 'level' && key !== 'glitch' ? box.amountDefault(key) : MIX_DEFAULTS[box.track(i).type][key], hold: canWave(tracks[i].type, `mix.${key}`) ? holdFor(i, `mix.${key}`) : null, say: box.say })); el.now = () => box.lfoOf(i, `mix.${key}`) && box.live.waves?.[i]?.[`mix.${key}`]; el.classList.add(`hue${tracks[i].colour}`); return el; };
  const control = k => {
    const c = EFFECTS[k], get = () => box.project().effects[k];
    if (c.kind === 'knob') { const el = add(makeKnob({ ...c, get, set: v => box.setEffect(k, v), reset: () => EFFECT_DEFAULTS[k], hold: holdFor(null, k), say: box.say })); el.now = () => box.lfoOf(null, k) && box.live.mixWaves?.[k]; return el; }
    const order = c.order || c.options.map((_, n) => n), row = choices(c.label, order.map(n => [n, c.options[n]]), v => { box.setEffect(k, +v); box.say(c.label, c.read(+v)); }), about = k === 'glitch.mode' ? h('p', { class: 'small' }) : null;
    if (order.length > 4) row.classList.add('many', order.length % 4 ? 'by3' : 'by4');
    const el = h('div', { class: 'wide' }, h('span', { class: 'small' }, c.label), row, about); el.show = () => { row.show(get()); if (about) about.textContent = KINDS[get()]; }; return add(el);
  };
  const letGo = [];
  const hear = (key, name) => {
    const b = h('button', { type: 'button', class: 'hear' }, 'Hold to hear it'); let id = null;
    const stop = () => { if (id === null) return; id = null; b.classList.remove('held'); box.audition(key, false); }; letGo.push(stop);
    const start = by => { if (id !== null) return; id = by; b.classList.add('held'); buzz(8); box.audition(key, true); box.say(name, key === 'duck' && !box.project().effects['duck.from'] && !tracks.some(t => t.type === 'drums') ? 'Add drums first: it follows the kick' : 'Far up, while you hold'); };
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); start(e.pointerId); }; b.onpointerup = b.onpointercancel = e => { if (e.pointerId === id) stop(); };
    b.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(-1); } }; b.onkeyup = b.onblur = stop; return b;
  };
  const into = (key, what) => tracks.map((_, i) => slider(i, key, what));
  const compare = add(h('button', { type: 'button', class: 'flip compare', onclick: () => { box.setPlain(!box.live.plain); box.say('Effects', box.live.plain ? 'Off' : 'On'); } })); compare.show = () => { compare.textContent = box.live.plain ? 'All effects are off. Tap to bring them back' : 'Turn all effects off to compare'; pressed(compare, box.live.plain); };
  const age = add(makeKnob({ label: 'Age', read: AGES, get: () => box.project().age, set: v => box.setClock({ age: v }), reset: () => .4, say: box.say }));
  const settings = names => { const grid = h('div', { class: 'knobs' }, names.map(k => { const el = control(k), show = el.show, only = ONLY[k]; if (only) { el.show = () => { el.hidden = !only(box.project().effects); show(); }; el.show(); } return el; })); return grid; };
  const card = (key, title, state, aside, ...rest) => {
    const small = h('small'), body = h('div', { class: 'body' }, rest), button = h('button', { type: 'button', class: 'fold' }, h('h3', {}, title), small), el = h('section', { class: 'unit' }, h('header', {}, button, aside), body);
    const set = on => { body.hidden = !on; button.setAttribute('aria-expanded', on); el.classList.toggle('open', on); }; set(open().has(key));
    button.onclick = () => { const on = body.hidden; fold(key, on); set(on); if (on) el.scrollIntoView({ block: 'nearest' }); };
    small.show = () => { const text = state(); if (small.textContent !== text) small.textContent = text; }; small.show(); add(small); return el;
  };
  const unused = key => tracks.length && !tracks.some((_, i) => box.track(i) && box.amount(i, key) > .005);
  // The LFOs on the effects, as on a track
  const list = h('div', { class: 'chips' }), waved = add(h('section', { class: 'moved' }, h('h3', {}, 'LFOs on the effects'), list)); let waves = null;
  waved.show = () => {
    const names = box.lfosAt(null).map(l => l.to), key = names.join(); if (key === waves) return; waves = key; waved.hidden = !names.length; const nameOf = k => box.lfoTarget(null, k);
    list.replaceChildren(...names.map((k, n) => h('div', {}, h('button', { type: 'button', 'aria-label': `Change LFO on ${nameOf(k)}`, onclick: holdFor(null, k) }, `${n + 1} ${nameOf(k)}`), h('button', { type: 'button', class: 'drop', 'aria-label': `Remove LFO on ${nameOf(k)}`, onclick: () => { const was = nameOf(k); box.setLfo(null, k, null); box.say('LFO removed', was); } }, '×'))));
  };
  const wave = () => parts.forEach(p => p.wave?.(p.now?.() ?? null));
  const el = h('div', { class: 'view mixer' }, waved,
    tracks.length ? card('level', 'Level', () => 'How loud each track is', null, h('div', { class: 'sliders' }, into('level', 'Level'))) : h('p', {}, 'Tracks you add show up here, with how loud each one is and which effects it goes through.'),
    UNITS.map(([key, title, about, knobs, amounts, state]) => card(key, title, () => amounts && unused(key) ? 'No track uses it' : state(box.project().effects), hear(key, title), h('p', {}, about), settings(knobs), amounts && tracks.length ? [h('p', { class: 'small' }, amounts), h('div', { class: 'sliders' }, into(key, title))] : null)),
    h('section', { class: 'unit' }, h('header', {}, h('div', {}, h('h3', {}, 'Age'), h('p', {}, 'How worn the whole box is: drifting pitch, uneven hits, leaking sound.')), age)),
    h('section', { class: 'unit' }, h('p', { class: 'small' }, 'Hold any knob or amount here to give it an LFO, or'), h('button', { type: 'button', onclick: () => openSheet(lfoPicker(null, 0, openSheet)) }, 'Choose an effect knob for an LFO')), compare);
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo.forEach(f => f()); });
  const show = () => { parts.forEach(p => p.show()); wave(); };
  return { el, show, wave, hide: () => letGo.forEach(f => f()), update(what) { if (['mix', 'effects', 'clock', 'patch', 'lfos'].includes(what)) show(); } };
}
