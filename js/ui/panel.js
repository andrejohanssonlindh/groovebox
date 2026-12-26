/* Every knob of one track in a single list, the most played ones first. Nothing hides behind a tab. */
import * as box from '../box.js';
import { canLock, controlOf, CONTROLS, fullName, MIX_CONTROLS, SOUND_KEYS } from '../controls.js';
import { defaultsFor, FACTORY, MIX_DEFAULTS, PIPES } from '../patches.js';
import { choices, h, pressed, tapOrHold } from './dom.js';
import { makeKnob } from './knob.js';
import { laneSheet } from './lane.js';
import { lfoPicker, lfoSheet } from './lfo-sheet.js';
import { onlyWhen } from './effect-parts.js';
import { makeOwnEffects, OWN_UNITS } from './own-effects.js';
import { makePadEditor, WAYS } from './pad-editor.js';
import { FIRST } from '../../audio/waves.js';
import { openPicker } from './wave-picker.js';
import { drawWave } from './wave-art.js';

const SECTIONS = {
  glod: [['Filter', 'cut', 'emp', 'cont', 'trk', 'drv'], ['Shape', 'atk', 'dec', 'sus', 'glide', 'rel'], ...[1, 2, 3].map(n => [`Oscillator ${n}`, ...['on', 'oct', 'wav', 'tun', 'lvl'].map(f => `o${n}${f}`)]), ['Wobble', 'rate', 'depth', 'lwav', 'lpit', 'lflt'], ['More', 'noise', 'pink', 'mode', 'gate', 'vol']],
  fold: [['Fold', 'fold', 'lean', 'cont', 'fdec', 'tone'], ['Shape', 'atk', 'dec', 'sus', 'rel', 'glide'], ['Oscillators', 'wav', 'shape', 'ratio', 'tune2', 'bend2', 'mix'], ['Wobble', 'rate', 'lfold', 'lbend', 'lpit'], ['More', 'ring', 'noise', 'body', 'gate', 'vol']],
  veck: [['Fold', 'fold', 'crease', 'lean', 'again', 'tone'], ['Shape', 'atk', 'dec', 'sus', 'rel', 'glide'], ['Wave', 'wav', 'pair', 'beat', 'core', 'low'], ['Wobble', 'rate', 'lfold', 'llean', 'lpit', 'apart'], ['More', 'cont', 'fdec', 'air', 'one', 'gate', 'vol']],
  poly: [['Filter', 'cut', 'res', 'cont', 'fdec', 'trk'], ['Shape', 'atk', 'dec', 'sus', 'rel', 'strum'], ['Oscillators', 'w1', 'w2', 'oct2', 'tune2', 'mix'], ['Thickness', 'width', 'sub', 'noise', 'thin', 'spread'], ['Wobble', 'rate', 'pwm', 'lflt', 'lpit', 'chorus'], ['More', 'gate', 'vol']]
};
const SHORT = [[/^Oscillator \d$/, 'On'], [/^Osc \d (.)/, (_, x) => x.toUpperCase()]];
const short = label => SHORT.reduce((s, [a, b]) => s.replace(a, b), label);

export function makePanel(i, chosen, openSheet) {
  const { type } = box.track(i), controls = CONTROLS[type]; let parts = [], moves = '', waves = '', way = 0;
  const plain = k => { const { patchName } = box.track(i); return [...box.saved().userPatches, ...FACTORY[type]].find(p => (p.type || type) === type && p.name === patchName)?.values[k] ?? defaultsFor(type)[k]; };
  const holdFor = k => () => openSheet(lfoSheet(i, k, openSheet)); // holding a knob leads to its LFO
  /* A choice of waves: the ones the instrument has, one tap after another, and as the last step the designed ones, on a small sheet of their own.
     Left without choosing, the next tap goes on from the first. Outside a step, holding goes to the designed ones at once. */
  function waveControl(k, c, value, set, back = null) {
    const name = h('b'), art = h('canvas', { hidden: true, 'aria-hidden': 'true' }), el = h('button', { type: 'button', class: 'pick' }, h('span', {}, short(c.label)), name, art); let passed = false;
    const put = v => { passed = false; set(v); box.say(c.label, c.read(v)); el.show(); }, own = () => { passed = true; openPicker({ title: c.label, now: value(), choose: put, openSheet }); };
    tapOrHold(el, { tap: () => { const v = value(); if (v >= FIRST || passed) put(0); else if (v + 1 < c.options.length) put(v + 1); else own(); }, hold: back || own, ms: 480 });
    el.show = () => { const v = value(), mine = v >= FIRST; name.textContent = c.read(v); art.hidden = !mine; name.classList.toggle('mine', mine); if (mine) drawWave(art, v); }; return el;
  }
  function control(k) {
    if (chosen.at) return stepControl(k);
    const c = controls[k], value = () => box.track(i).patch[k]; let el;
    if (c.kind === 'knob') el = makeKnob({ ...c, get: () => box.valueNow(i, k), set: v => box.setControl(i, k, v), reset: () => plain(k), start: () => box.grab(i, k), end: () => box.letGo(i, k), hold: holdFor(k), say: box.say });
    else if (c.kind === 'switch') { el = h('button', { type: 'button', class: 'flip', onclick: () => { box.setControl(i, k, value() ? 0 : 1); box.say(c.label, c.read(value())); } }, short(c.label)); el.show = () => pressed(el, value()); }
    else if (c.own) el = waveControl(k, c, value, v => box.setControl(i, k, v));
    else { const text = h('b'); el = h('button', { type: 'button', class: 'pick', onclick: () => { const v = (value() + 1) % c.options.length; box.setControl(i, k, v); box.say(c.label, c.read(v)); } }, h('span', {}, short(c.label)), text); el.show = () => { text.textContent = c.read(value()); }; }
    el.control = k; parts.push(el); return el;
  }
  /* The same control for one step alone. What is set there is marked, and holding it gives it back to the track. */
  function stepControl(k) {
    const { at } = chosen, c = controlOf(type, k), value = () => box.stepValue(i, at, k); let el, changed = false;
    const set = v => { changed = true; box.setLock(i, at, k, v); }, back = () => { box.clearLocks(i, at, k); box.say(c.label, `${c.read(value())}, as on the track`); box.tryStep(i, at); }, heard = () => { if (changed) box.tryStep(i, at); changed = false; };
    if (c.kind === 'knob') el = makeKnob({ ...c, get: value, set, reset: () => { back(); return null; }, end: heard, hold: back, say: box.say });
    else if (c.own) el = waveControl(k, c, () => Math.round(value()), v => { set(v); heard(); }, back);
    else {
      const flips = c.kind === 'switch', text = h('b'), next = () => { const v = c.order ? c.order[(c.order.indexOf(Math.round(value())) + 1) % c.order.length] : (Math.round(value()) + 1) % (flips ? 2 : c.options.length); set(v); box.say(c.label, c.read(v)); heard(); };
      el = h('button', { type: 'button', class: flips ? 'flip' : 'pick' }, flips ? short(c.label) : [h('span', {}, short(c.label)), text]); tapOrHold(el, { tap: next, hold: back, ms: 480 }); el.show = () => { if (flips) pressed(el, value()); else text.textContent = c.read(Math.round(value())); };
    }
    el.control = k; parts.push(el); return el;
  }
  const section = (title, items, most = 6) => { const g = h('div', { class: 'panel' }, items); g.style.setProperty('--cols', Math.min(most, Math.max(5, items.length))); return h('section', {}, h('h3', {}, title), g); };
  // Outside a step, how much goes to an effect is on the effect itself
  const mix = () => section(type === 'drums' ? 'All drums' : 'In the mix', Object.keys(MIX_CONTROLS).filter(name => controlOf(type, name) && (chosen.at || !OWN_UNITS.some(([key]) => name === `mix.${key}`))).map(name => { if (chosen.at) return stepControl(name); const k = name.slice(4), el = makeKnob({ ...MIX_CONTROLS[name], get: () => box.track(i)[k], set: v => box.setMix(i, { [k]: v }), reset: () => MIX_DEFAULTS[type][k], hold: holdFor(name), say: box.say }); el.control = name; parts.push(el); return el; }));
  const effects = makeOwnEffects(i, openSheet);
  /* For one step, the settings of the effects that are the track's own */
  const stepEffects = () => { const at = () => Object.fromEntries(['delay.way'].map(k => [k, Math.round(box.stepValue(i, chosen.at, `fx.${k}`))])); return OWN_UNITS.filter(([key]) => box.hasOwn(i, key)).map(([key, title, , names]) => section(`Its own ${title.toLowerCase()}`, names.map(k => onlyWhen(k, stepControl(`fx.${k}`), at, () => box.track(i).own)))); };
  const editor = type === 'sampler' ? makePadEditor(i, openSheet, control, () => chosen.sound) : null;
  /* For one step, picking the character that the drum has anyway gives it back to the track */
  const character = (k, sound) => {
    const c = controls[k], own = () => box.track(i).patch[k], el = choices(`${sound} character`, c.options.map((name, n) => [n, name]), v => {
      if (!chosen.at) box.setControl(i, k, +v); else if (+v === Math.round(own())) box.clearLocks(i, chosen.at, k); else box.setLock(i, chosen.at, k, +v);
      box.say(sound, c.read(+v)); el.show(); if (chosen.at) box.tryStep(i, chosen.at); else if (!box.live.playing) box.noteOn(i, chosen.sound);
    }), mark = el.show;
    el.show = () => mark(Math.round(chosen.at ? box.stepValue(i, chosen.at, k) : own())); el.control = k; parts.push(el); return el;
  };
  const drum = () => {
    const s = SOUND_KEYS[chosen.sound], { sound } = controls[`${s}.tune`], knobs = list => list.map(f => `${s}.${f}`).filter(k => controls[k]).map(control), first = section(sound, knobs(['tune', 'decay', 'tone', 'own', 'level']));
    first.children[0].after(character(`${s}.kind`, sound));
    return [first, section(`Shape the ${sound.toLowerCase()}`, knobs(['snap', 'hold', 'slide', 'filter', 'crush'])), section(`${sound} in the mix`, knobs(PIPES))];
  };

  /* A pad's knobs for one step. Where it starts and ends are knobs here, since the wave shows the pad as a whole. */
  const padStep = () => {
    const pad = `pad${chosen.sound + 1}.`; way = Math.round(box.stepValue(i, chosen.at, `${pad}way`)); const [, , , knobs, picks] = WAYS[way];
    return [section(box.track(i).samples[chosen.sound]?.name || `Pad ${chosen.sound + 1}`, ['start', 'end', ...knobs].map(f => control(pad + f)), 5), h('div', { class: 'toolgrid' }, ['way', ...picks].filter(f => canLock(type, pad + f)).map(f => control(pad + f)))];
  };
  const stale = () => !!chosen.at && type === 'sampler' && Math.round(box.stepValue(i, chosen.at, `pad${chosen.sound + 1}.way`)) !== way; // another way of playing has other knobs

  // The LFOs on this track, in the same manner as recorded movement below
  const lfoList = h('div', { class: 'chips' }), waved = h('section', { class: 'moved' }, h('h3', {}, 'LFOs'), lfoList), nameOf = k => box.lfoTarget(i, k);
  const showLfos = () => {
    const names = box.track(i).lfos.map(l => l.to).filter(k => !box.isIdle(i, k)), key = names.join(); if (key === waves) return; waves = key; waved.hidden = !names.length || !!chosen.at;
    lfoList.replaceChildren(...names.map(k => h('div', {}, h('button', { type: 'button', 'aria-label': `Change LFO on ${nameOf(k)}`, onclick: () => openSheet(lfoSheet(i, k, openSheet)) }, `${box.lfoNumber(i, k)} ${nameOf(k)}`), h('button', { type: 'button', class: 'drop', 'aria-label': `Remove LFO on ${nameOf(k)}`, onclick: () => { const was = nameOf(k); box.setLfo(i, k, null); box.say('LFO removed', was); } }, '×'))));
  };
  const addLfo = h('section', {}, h('h3', {}, 'Hold any knob to give it an LFO, or'), h('button', { type: 'button', onclick: () => openSheet(lfoPicker(i, chosen.sound, openSheet)) }, 'Choose a knob for an LFO'));
  /* A dot beside a knob shows where its LFO has it */
  const wave = () => { const now = box.live.waves?.[i]; parts.forEach(p => p.wave?.(now && box.lfoOf(i, p.control) ? now[p.control] ?? null : null)); if (!chosen.at) effects.wave(now); };

  // Recorded movement: what there is, and a way to take it off
  const list = h('div', { class: 'chips' }), moved = h('section', { class: 'moved' }, h('h3', {}, 'Recorded movement'), list);
  const showMoves = () => {
    const names = box.movedKnobs(i), key = names.join(); if (key === moves) return; moves = key; moved.hidden = !names.length || !!chosen.at;
    list.replaceChildren(...names.map(k => h('div', {}, h('button', { type: 'button', 'aria-label': `Draw ${fullName(controls[k])}`, onclick: () => openSheet(laneSheet(i, k)) }, fullName(controls[k])), h('button', { type: 'button', class: 'drop', 'aria-label': `Remove movement of ${fullName(controls[k])}`, onclick: () => box.clearMovement(i, k) }, '×'))), ...(names.length > 1 ? [h('button', { type: 'button', class: 'quiet', onclick: () => box.clearMovement(i) }, 'Remove all')] : []));
    parts.forEach(p => p.classList.toggle('moves', names.includes(p.control)));
  };
  const el = h('div', { class: 'knoblist' });
  const show = () => { parts.forEach(p => p.show()); if (!chosen.at) { editor?.show(); effects.show(); } showMoves(); showLfos(); wave(); const own = chosen.at && box.stepAt(i, chosen.at)?.k || {}; parts.forEach(p => p.classList.toggle('own', p.control in own)); };
  function build() {
    parts = []; moves = waves = null; if (!chosen.at) editor?.build();
    el.replaceChildren(waved, moved, ...(type === 'drums' ? drum() : editor ? chosen.at ? padStep() : [editor.el] : SECTIONS[type].map(([title, ...names]) => section(title, names.map(control)))), ...(chosen.at && type === 'drums' ? [] : [mix()]), ...(chosen.at ? type === 'drums' ? [] : stepEffects() : [effects.el, addLfo])); show();
  }
  build();
  return { el, build, show, wave, busy: () => !!el.querySelector('.held'), update(what) { if (what === 'pads' || (what === 'patch' && !chosen.at && editor?.stale()) || (what === 'variation' && stale())) build(); else if (['step', 'patch', 'lfos', 'mix', 'slot', 'variation', 'clock', 'waves'].includes(what)) show(); } };
}
