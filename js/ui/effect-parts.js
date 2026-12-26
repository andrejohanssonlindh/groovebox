/* What Mix and the effects on a track's page have in common: which effects there are, their choices, and parts that fold open. */
import * as box from '../box.js';
import { EFFECTS } from '../controls.js';
import { choices, h } from './dom.js';

export const read = (effects, k) => EFFECTS[k].read(effects[k]);
// name, what it does, its own controls, what the amount for each track is called (none: it works on the mix as a whole), and how it stands while folded
export const UNITS = [
  ['filter', 'Filter', 'Takes away a part of the sound, or makes it ring.', ['filter.type', 'filter.cut', 'filter.res', 'filter.cont', 'filter.time', 'filter.trk'], 'How much of each track goes through it', e => `${read(e, 'filter.type')}, ${read(e, 'filter.cut')}`],
  ['chorus', 'Chorus', 'Plays a swaying copy next to the sound, which makes it wide and soft.', ['chorus.kind', 'chorus.rate', 'chorus.depth', 'chorus.width', 'chorus.back', 'chorus.bass'], 'How much chorus each track gets', e => read(e, 'chorus.kind')],
  ['delay', 'Echo', 'Repeats what you play, in time with the beat.', ['delay.way', 'delay.time', 'delay.free', 'delay.repeats', 'delay.tone', 'delay.thin', 'delay.wobble', 'delay.dirt', 'delay.width', 'delay.room', 'delay.duck'], 'How much of each track echoes', e => `${read(e, e['delay.way'] ? 'delay.free' : 'delay.time')}, ${read(e, 'delay.repeats')} repeats`],
  ['reverb', 'Reverb', 'Puts the sound in a room.', ['reverb.type', 'reverb.decay', 'reverb.tone', 'reverb.wait', 'reverb.thin', 'reverb.width', 'reverb.duck'], 'How far into the room each track is', e => `${read(e, 'reverb.type')}, ${read(e, 'reverb.decay')} long`],
  ['glitch', 'Glitch', 'Grabs what just played and breaks it up, on steps picked by chance.', ['glitch.mode', 'glitch.often', 'glitch.lasts', 'glitch.piece', 'glitch.pitch', 'glitch.echo'], 'How much of each track goes through it', e => `${read(e, 'glitch.mode')}, ${read(e, 'glitch.often').toLowerCase()}`],
  ['drive', 'Drive', 'Makes a track rougher and thicker.', ['drive.kind', 'drive.tone'], 'How hard each track is driven', e => read(e, 'drive.kind')],
  ['duck', 'Duck', 'Each time a kick drum plays, the other sounds dip and swell back. Turn a track up here to make it pump. It can follow the beat too, without any drums.', ['duck.from', 'duck.length', 'duck.stay', 'duck.wet'], 'How far each track dips', e => `Follows the ${read(e, 'duck.from').toLowerCase()}`],
  ['glue', 'Glue', 'Squeezes the whole mix together, so it moves as one.', ['glue', 'glue.bite', 'glue.rest', 'glue.bass'], '', e => read(e, 'glue')],
  ['tape', 'Tape', 'Rounds off and warms up the whole mix.', ['tape', 'tape.soft', 'tape.body', 'tape.wow'], '', e => read(e, 'tape')]
];
// Settings that only count while another one stands a certain way
const ONLY = { 'delay.time': e => !e['delay.way'], 'delay.free': e => e['delay.way'], 'duck.wet': (e, own) => !own || own.includes('delay') || own.includes('reverb') };
const KINDS = { 'glitch.mode': ['The same bit, over and over.', 'Bits of the last bar, in the wrong order.', 'What just played, backwards.', 'Slows down to a halt, like a record under a hand.', 'A scratched disc that hangs, then jumps on.', 'Scattered grains, some of them high, low or turned round.', 'Cuts holes in time with the beat.', 'A bad connection: crushed, then gone, then back.', 'A different one every time.'],
  'filter.type': ['Takes away the top, steeply. The filter from Glöd.', 'Takes away the top, gently.', 'Takes away the bottom, steeply.', 'Takes away the bottom, gently.', 'Leaves only what is around the cutoff.', 'Takes out what is around the cutoff.', 'Rings like a string or a pipe. The cutoff is its tone, and Key track makes it follow your notes.', 'Like Comb, but hollow, like a bottle.', 'Speaks. The cutoff goes from oo by way of ah to ee.'],
  'chorus.kind': ['One slow copy on each side.', 'Three copies on each side, like a string machine.', 'Very short, so that it sweeps. Feedback makes it whistle.', 'Only the copy: the pitch sways.'] };

const KEY = 'hard.mix'; let opened = null;
const open = () => { if (!opened) { try { opened = new Set(JSON.parse(localStorage.getItem(KEY)) || ['level']); } catch { opened = new Set(['level']); } } return opened; };
const fold = (key, on) => { open()[on ? 'add' : 'delete'](key); try { localStorage.setItem(KEY, JSON.stringify([...opened])); } catch { /* it lasts until the app is closed */ } };

/* A choice laid out side by side, with a line about it where a name does not say enough */
export function effectChoice(k, get, set) {
  const c = EFFECTS[k], order = c.order || c.options.map((_, n) => n), row = choices(c.label, order.map(n => [n, c.options[n]]), v => { set(+v); box.say(c.label, c.read(+v)); }), about = KINDS[k] ? h('p', { class: 'small' }) : null;
  if (order.length > 4) row.classList.add('many', order.length % 4 ? 'by3' : 'by4');
  const el = h('div', { class: 'wide' }, h('span', { class: 'small' }, c.label), row, about); el.show = () => { row.show(get()); if (about) about.textContent = KINDS[k][get()]; }; el.show(); return el;
}
/* Hides a setting while it does not count. own: which effects a track has to itself, if it is about one */
export function onlyWhen(k, el, effects, own = () => null) { const only = ONLY[k], show = el.show; if (only) { el.show = () => { el.hidden = !only(effects(), own()); show(); }; el.show(); } return el; }

/* A part that folds open on its name. state: how it stands, in a few words. turned: told when it is opened, before it shows */
export function foldCard(key, title, state, aside, rest, turned = () => {}) {
  const small = h('small'), body = h('div', { class: 'body' }, rest), button = h('button', { type: 'button', class: 'fold' }, h('h3', {}, title), small), el = h('section', { class: 'unit' }, h('header', {}, button, aside), body);
  const set = on => { body.hidden = !on; button.setAttribute('aria-expanded', on); el.classList.toggle('open', on); }; set(open().has(key));
  button.onclick = () => { const on = body.hidden; fold(key, on); if (on) turned(); set(on); if (on) el.scrollIntoView({ block: 'nearest' }); };
  const card = { el, body, get open() { return !body.hidden; }, show() { const text = state(); if (small.textContent !== text) small.textContent = text; }, sync() { if (open().has(key) === body.hidden) set(body.hidden); } }; card.show(); return card;
}
