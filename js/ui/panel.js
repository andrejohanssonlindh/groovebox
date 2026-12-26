/* Every knob of one track in a single list, the most played ones first. Nothing hides behind a tab. */
import * as box from '../box.js';
import { centre, CONTROLS, fullName, percent, SOUND_KEYS } from '../controls.js';
import { defaultsFor, FACTORY, MIX_DEFAULTS, PIPES } from '../patches.js';
import { choices, h, pressed } from './dom.js';
import { makeKnob } from './knob.js';
import { laneSheet } from './lane.js';
import { makePadEditor } from './pad-editor.js';

const SECTIONS = {
  glod: [['Filter', 'cut', 'emp', 'cont', 'trk', 'drv'], ['Shape', 'atk', 'dec', 'sus', 'glide', 'rel'], ...[1, 2, 3].map(n => [`Oscillator ${n}`, ...['on', 'oct', 'wav', 'tun', 'lvl'].map(f => `o${n}${f}`)]), ['Wobble', 'rate', 'depth', 'lwav', 'lpit', 'lflt'], ['More', 'noise', 'pink', 'mode', 'gate', 'vol']],
  fold: [['Fold', 'fold', 'lean', 'cont', 'fdec', 'tone'], ['Shape', 'atk', 'dec', 'sus', 'rel', 'glide'], ['Oscillators', 'shape', 'ratio', 'tune2', 'bend2', 'mix'], ['Wobble', 'rate', 'lfold', 'lbend', 'lpit'], ['More', 'ring', 'noise', 'body', 'gate', 'vol']],
  poly: [['Filter', 'cut', 'res', 'cont', 'fdec', 'trk'], ['Shape', 'atk', 'dec', 'sus', 'rel', 'strum'], ['Oscillators', 'w1', 'w2', 'oct2', 'tune2', 'mix'], ['Thickness', 'width', 'sub', 'noise', 'thin', 'spread'], ['Wobble', 'rate', 'pwm', 'lflt', 'lpit', 'chorus'], ['More', 'gate', 'vol']]
};
const SHORT = [[/^Oscillator \d$/, 'On'], [/^Osc \d (.)/, (_, x) => x.toUpperCase()]];
const short = label => SHORT.reduce((s, [a, b]) => s.replace(a, b), label);
const MIX = [['Level', 'level'], ['Pan', 'pan', centre], ['Drive', 'drive'], ['Echo', 'delay'], ['Reverb', 'reverb'], ['Duck', 'duck', v => v < .02 ? 'Off' : `${percent(v)} down at each kick`]];

export function makePanel(i, chosen, openSheet) {
  const { type } = box.track(i), controls = CONTROLS[type]; let parts = [], moves = '';
  const plain = k => { const { patchName } = box.track(i); return [...box.saved().userPatches, ...FACTORY[type]].find(p => (p.type || type) === type && p.name === patchName)?.values[k] ?? defaultsFor(type)[k]; };
  function control(k) {
    const c = controls[k], value = () => box.track(i).patch[k]; let el;
    if (c.kind === 'knob') { el = makeKnob({ ...c, get: () => box.valueNow(i, k), set: v => box.setControl(i, k, v), reset: () => plain(k), start: () => box.grab(i, k), end: () => box.letGo(i, k), say: box.say }); el.control = k; }
    else if (c.kind === 'switch') { el = h('button', { type: 'button', class: 'flip', onclick: () => { box.setControl(i, k, value() ? 0 : 1); box.say(c.label, c.read(value())); } }, short(c.label)); el.show = () => pressed(el, value()); }
    else { const text = h('b'); el = h('button', { type: 'button', class: 'pick', onclick: () => { const v = (value() + 1) % c.options.length; box.setControl(i, k, v); box.say(c.label, c.read(v)); } }, h('span', {}, short(c.label)), text); el.show = () => { text.textContent = c.read(value()); }; }
    parts.push(el); return el;
  }
  const section = (title, items) => { const g = h('div', { class: 'panel' }, items); g.style.setProperty('--cols', Math.max(5, items.length)); return h('section', {}, h('h3', {}, title), g); };
  const mix = () => section(type === 'drums' ? 'All drums' : 'In the mix', MIX.filter((_, n) => type !== 'drums' || n < 2).map(([label, k, read = percent]) => { const el = makeKnob({ label, read, get: () => box.track(i)[k], set: v => box.setMix(i, { [k]: v }), reset: () => MIX_DEFAULTS[type][k], say: box.say }); parts.push(el); return el; }));
  const editor = type === 'sampler' ? makePadEditor(i, openSheet, control, () => chosen.sound) : null;
  const drum = () => { const s = SOUND_KEYS[chosen.sound], fields = ['tune', 'decay', 'tone', 'own', 'level'].map(f => `${s}.${f}`); const { sound } = controls[fields[0]]; const character = () => { const k = `${s}.kind`, c = controls[k], el = choices(`${sound} character`, c.options.map((name, n) => [n, name]), v => { box.setControl(i, k, +v); box.say(sound, c.read(+v)); el.show(); if (!box.live.playing) box.noteOn(i, chosen.sound); }), mark = el.show; el.show = () => mark(box.track(i).patch[k]); parts.push(el); return el; };
    const first = section(sound, fields.map(control)); first.children[0].after(character());
    return [first, section(`Shape the ${sound.toLowerCase()}`, ['snap', 'hold', 'slide', 'filter', 'crush'].map(f => control(`${s}.${f}`))), section(`${sound} in the mix`, PIPES.map(f => `${s}.${f}`).filter(k => controls[k]).map(control))]; };

  // Recorded movement: what there is, and a way to take it off
  const list = h('div', { class: 'chips' }), moved = h('section', { class: 'moved' }, h('h3', {}, 'Recorded movement'), list);
  const showMoves = () => {
    const names = box.movedKnobs(i), key = names.join(); if (key === moves) return; moves = key; moved.hidden = !names.length;
    list.replaceChildren(...names.map(k => h('div', {}, h('button', { type: 'button', 'aria-label': `Draw ${fullName(controls[k])}`, onclick: () => openSheet(laneSheet(i, k)) }, fullName(controls[k])), h('button', { type: 'button', class: 'drop', 'aria-label': `Remove movement of ${fullName(controls[k])}`, onclick: () => box.clearMovement(i, k) }, '×'))), ...(names.length > 1 ? [h('button', { type: 'button', class: 'quiet', onclick: () => box.clearMovement(i) }, 'Remove all')] : []));
    parts.forEach(p => p.classList.toggle('moves', names.includes(p.control)));
  };
  const el = h('div', { class: 'knoblist' });
  const show = () => { parts.forEach(p => p.show()); editor?.show(); showMoves(); };
  function build() {
    parts = []; moves = null; editor?.build();
    el.replaceChildren(moved, ...(type === 'drums' ? drum() : editor ? [editor.el] : SECTIONS[type].map(([title, ...names]) => section(title, names.map(control)))), mix()); show();
  }
  build();
  return { el, build, show, busy: () => !!el.querySelector('.held'), update(what) { if (what === 'pads' || (what === 'patch' && editor?.stale())) build(); else if (['step', 'patch', 'mix', 'slot', 'variation', 'clock'].includes(what)) show(); } };
}
