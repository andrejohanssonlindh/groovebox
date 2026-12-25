/* Sound: the full panel for the selected track, its patches, and the mix. */
import * as box from '../box.js';
import { CONTROLS, percent, SOUND_KEYS, SOUND_NAMES } from '../controls.js';
import { FACTORY } from '../patches.js';
import { choices, h, pressed } from './dom.js';
import { TRACK_NAMES } from './jam.js';
import { makeKnob } from './knob.js';

const AGES = v => v < .05 ? 'Factory fresh' : v < .35 ? 'Well kept' : v < .65 ? 'Played in' : v < .88 ? 'Tired' : 'Needs service';

export function makeSound(i) {
  const type = box.track(i).type, controls = CONTROLS[type], drums = type === 'drums';
  let tab = 'first', sound = 'kick', parts = [];
  const factory = () => [...FACTORY[type], ...box.saved().userPatches.filter(u => u.type === type)];
  const resetValue = k => factory().find(p => p.name === box.track(i).patchName)?.values[k] ?? FACTORY[type][0].values[k];

  function control(k) {
    const c = controls[k]; let el;
    if (c.kind === 'knob') el = makeKnob({ ...c, get: () => box.valueNow(i, k), set: v => box.setControl(i, k, v), reset: () => resetValue(k), start: () => box.grab(i, k), end: () => box.letGo(i, k), say: box.say });
    else if (c.kind === 'switch') { el = h('button', { type: 'button', class: 'flip', onclick: () => { box.setControl(i, k, box.track(i).patch[k] ? 0 : 1); box.say(c.label, c.read(box.track(i).patch[k])); } }, c.label.replace('Oscillator', 'Osc')); el.show = () => pressed(el, box.track(i).patch[k]); }
    else { const value = h('b'); el = h('button', { type: 'button', class: 'pick', onclick: () => { const v = (box.track(i).patch[k] + 1) % c.options.length; box.setControl(i, k, v); box.say(c.label, c.read(v)); } }, h('span', {}, c.label.replace(/^Osc \d (.)/, (_, x) => x.toUpperCase())), value); el.show = () => { value.textContent = c.read(box.track(i).patch[k]); }; }
    parts.push(el); return el;
  }
  const grid = (cols, ...items) => { const g = h('div', { class: 'panel' }, items); g.style.setProperty('--cols', cols); return g; };

  const pages = {
    first: () => drums ? drumPanel() : [grid(5, ['cut', 'emp', 'cont', 'trk', 'drv', 'atk', 'dec', 'sus', 'glide', 'vol'].map(control)), grid(2, control('rel'), control('mode'))],
    osc: () => [1, 2, 3].map(n => { const g = grid(5, ['on', 'oct', 'wav', 'tun', 'lvl'].map(f => control(`o${n}${f}`))); g.classList.add('osc'); return g; }),
    wobble: () => [grid(4, ['rate', 'depth', 'noise', 'gate'].map(control)), grid(2, ['lwav', 'pink', 'lpit', 'lflt'].map(control))],
    patches: patchList, mix: mixPanel
  };
  function drumPanel() {
    const panel = h('div', { class: 'swap' });
    const pick = h('div', { class: 'sounds' }, SOUND_KEYS.map(s => h('button', { type: 'button', data: { s }, onpointerdown: () => { box.noteOn(i, SOUND_KEYS.indexOf(s)); choose(s); } }, SOUND_NAMES[s])));
    const choose = s => { sound = s; parts = []; for (const b of pick.children) pressed(b, b.dataset.s === s); panel.replaceChildren(grid(5, ['tune', 'decay', 'tone', 'own', 'level'].map(f => control(`${s}.${f}`)))); };
    choose(sound); return [pick, panel];
  }
  function patchList() {
    const list = h('div', { class: 'patches' }), name = h('input', { type: 'text', maxlength: 24, placeholder: 'Name', 'aria-label': 'Name for this sound', autocomplete: 'off' });
    const fill = () => list.replaceChildren(...factory().map(p => {
      const own = 'type' in p, b = h('button', { type: 'button', onclick: () => box.loadPatch(i, p) }, p.name); pressed(b, p.name === box.track(i).patchName);
      return h('div', {}, b, own ? h('button', { type: 'button', class: 'drop', 'aria-label': `Delete ${p.name}`, onclick: e => { const x = e.currentTarget; if (x.dataset.sure) box.saved().deletePatch(p); else { x.dataset.sure = 1; x.textContent = 'Delete?'; setTimeout(() => { delete x.dataset.sure; x.textContent = '×'; }, 2500); } } }, '×') : null);
    }));
    const save = h('form', { class: 'save', onsubmit: e => { e.preventDefault(); let n = name.value.trim(); if (!n) return name.focus(); if (FACTORY[type].some(p => p.name === n)) n += ' 2'; box.saved().savePatch(i, n); name.value = ''; name.blur(); box.say('Saved', n); } }, name, h('button', { class: 'strong' }, 'Save sound'));
    list.show = fill; parts.push(list); fill(); return [list, save];
  }
  function mixPanel() {
    const knobs = box.project().tracks.map((_, k) => {
      const make = (label, key, read, reset) => { const el = makeKnob({ label, read, get: () => box.track(k)[key], set: v => box.setMix(k, { [key]: v }), reset: () => reset, say: (l, v) => box.say(`${TRACK_NAMES[box.track(k).type]} ${l.toLowerCase()}`, v) }); parts.push(el); return el; };
      return h('section', {}, h('h3', {}, TRACK_NAMES[box.track(k).type]), make('Level', 'level', percent, .8), make('Pan', 'pan', v => Math.abs(v - .5) < .02 ? 'Centre' : `${Math.round(Math.abs(v - .5) * 200)}% ${v < .5 ? 'left' : 'right'}`, .5));
    });
    const age = makeKnob({ label: 'Age', read: AGES, get: () => box.project().age, set: v => box.setClock({ age: v }), reset: () => .4, say: box.say }); parts.push(age);
    return [h('div', { class: 'mix' }, knobs, h('section', {}, h('h3', {}, 'Whole box'), age))];
  }

  const tabs = choices('Panel', drums ? [['first', 'Sounds'], ['patches', 'Kits'], ['mix', 'Mix']] : [['first', 'Filter'], ['osc', 'Osc'], ['wobble', 'Wobble'], ['patches', 'Patches'], ['mix', 'Mix']], v => { tab = v; build(); });
  const body = h('div', { class: 'body' }), el = h('div', { class: 'view sound' }, tabs, body);
  function build() { parts = []; body.replaceChildren(...pages[tab]()); tabs.show(tab); show(); }
  const show = () => parts.forEach(p => p.show());
  build();
  return { el, show, update(what) { if (['step', 'patch', 'mix', 'clock', 'project', 'patches', 'slot'].includes(what)) { if (what === 'step' && (tab === 'patches' || tab === 'mix')) return; show(); } } };
}
