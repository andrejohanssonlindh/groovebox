/* Sound: the full panel for the selected track, its patches, and the mix. */
import * as box from '../box.js';
import { CONTROLS, EFFECTS, percent, SOUND_KEYS, SOUND_NAMES, TRACKS } from '../controls.js';
import { EFFECT_DEFAULTS, FACTORY, MIX_DEFAULTS } from '../patches.js';
import { choices, h, pressed } from './dom.js';
import { makeKnob } from './knob.js';
import { makePadEditor } from './pad-editor.js';

const AGES = v => v < .05 ? 'Factory fresh' : v < .35 ? 'Well kept' : v < .65 ? 'Played in' : v < .88 ? 'Tired' : 'Needs service';

export function makeSound(i, openSheet) {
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

  const editor = type === 'sampler' ? makePadEditor(i, openSheet, () => { parts = []; }, control) : null;
  // The synths: which knobs are on each tab, as [columns, ...controls] for each group
  const PANELS = {
    glod: { first: [[5, 'cut', 'emp', 'cont', 'trk', 'drv', 'atk', 'dec', 'sus', 'glide', 'vol'], [2, 'rel', 'mode']], wobble: [[4, 'rate', 'depth', 'noise', 'gate'], [2, 'lwav', 'pink', 'lpit', 'lflt']] },
    fold: { first: [[4, 'fold', 'lean', 'cont', 'fdec', 'tone', 'body', 'glide', 'vol'], [4, 'atk', 'dec', 'sus', 'rel']], osc: [[4, 'shape', 'bend2', 'tune2', 'mix'], [3, 'ratio', 'ring', 'noise']], wobble: [[4, 'rate', 'lfold', 'lbend', 'lpit'], [4, 'gate']] },
    poly: { first: [[5, 'cut', 'res', 'cont', 'fdec', 'trk', 'atk', 'dec', 'sus', 'rel', 'vol']], osc: [[3, 'w1', 'w2', 'oct2'], [4, 'tune2', 'mix', 'width', 'sub', 'noise', 'thin']], wobble: [[4, 'rate', 'pwm', 'lflt', 'lpit'], [4, 'chorus', 'spread', 'strum', 'gate']] }
  };
  const groups = name => PANELS[type][name].map(([cols, ...names]) => grid(cols, names.map(control)));
  const pages = {
    first: () => drums ? drumPanel() : type === 'sampler' ? [editor.el] : groups('first'),
    osc: () => type !== 'glod' ? groups('osc') : [1, 2, 3].map(n => { const g = grid(5, ['on', 'oct', 'wav', 'tun', 'lvl'].map(f => control(`o${n}${f}`))); g.classList.add('osc'); return g; }),
    wobble: () => groups('wobble'),
    patches: patchList, mix: mixPanel, effects: effectsPanel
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
  const centre = v => Math.abs(v - .5) < .02 ? 'Centre' : `${Math.round(Math.abs(v - .5) * 200)}% ${v < .5 ? 'left' : 'right'}`;
  function mixPanel() {
    return [h('div', { class: 'mix' }, box.project().tracks.map((t, k) => {
      const make = (label, key, read = percent) => { const el = makeKnob({ label, read, get: () => box.track(k)[key], set: v => box.setMix(k, { [key]: v }), reset: () => MIX_DEFAULTS[t.type][key], say: (l, v) => box.say(`${TRACKS[t.type].name} ${l.toLowerCase()}`, v) }); parts.push(el); return el; };
      return h('section', {}, h('h3', {}, TRACKS[t.type].name), h('div', { class: 'mixrow' },
        make('Level', 'level'), make('Pan', 'pan', centre), make('Drive', 'drive'), make('Delay', 'delay'), make('Reverb', 'reverb'), t.type === 'drums' ? null : make('Duck', 'duck')));
    }))];
  }
  function effectsPanel() {
    const make = k => {
      const c = EFFECTS[k], get = () => box.project().effects[k]; let el;
      if (c.kind === 'knob') el = makeKnob({ ...c, get, set: v => box.setEffect(k, v), reset: () => EFFECT_DEFAULTS[k], say: (l, v) => box.say(c.unit ? `${c.unit} ${l.toLowerCase()}` : l, v) });
      else { const value = h('b'); el = h('button', { type: 'button', class: 'pick', onclick: () => { const v = (get() + 1) % c.options.length; box.setEffect(k, v); box.say(c.label, c.read(v)); } }, h('span', {}, c.label), value); el.show = () => { value.textContent = c.read(get()); }; }
      parts.push(el); return el;
    };
    const age = makeKnob({ label: 'Age', read: AGES, get: () => box.project().age, set: v => box.setClock({ age: v }), reset: () => .4, say: box.say }); parts.push(age);
    const compare = h('button', { type: 'button', class: 'flip compare', onclick: () => { box.setPlain(!box.live.plain); box.say('Effects', box.live.plain ? 'Off' : 'On'); } }); compare.show = () => { compare.textContent = box.live.plain ? 'Effects are off. Tap to bring them back' : 'Compare without effects'; pressed(compare, box.live.plain); }; parts.push(compare);
    const unit = (title, ...items) => h('section', {}, h('h3', {}, title), h('div', { class: 'mixrow four' }, items));
    return [h('div', { class: 'mix' }, unit('Tape delay', ...['time', 'repeats', 'tone', 'wobble'].map(k => make(`delay.${k}`))), unit('Reverb', ...['type', 'decay', 'tone'].map(k => make(`reverb.${k}`))), unit('Whole mix', make('glue'), make('tape'), age)), compare];
  }

  const tabs = choices('Panel', type === 'sampler' ? [['first', 'Pads'], ['mix', 'Mix'], ['effects', 'Effects']] : drums ? [['first', 'Sounds'], ['patches', 'Kits'], ['mix', 'Mix'], ['effects', 'Effects']] : [['first', type === 'fold' ? 'Fold' : 'Filter'], ['osc', 'Osc'], ['wobble', 'Wobble'], ['patches', 'Patches'], ['mix', 'Mix'], ['effects', 'Effects']], v => { tab = v; build(); });
  const body = h('div', { class: 'body' }), el = h('div', { class: 'view sound' }, tabs, body);
  function build() { parts = []; if (tab === 'first') editor?.build(); body.replaceChildren(...pages[tab]()); tabs.show(tab); show(); }
  const show = () => { parts.forEach(p => p.show()); if (tab === 'first') editor?.show(); };
  build();
  return { el, show, update(what) { if (['step', 'patch', 'pads', 'mix', 'effects', 'clock', 'project', 'patches', 'slot'].includes(what)) { if (what === 'step' && ['patches', 'mix', 'effects'].includes(tab)) return; show(); } } };
}
