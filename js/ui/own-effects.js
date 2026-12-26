/* The effects on a track's page. How much of the track goes into each is the knob in its corner, there whether it is folded open or not. Each one follows Mix until the track gets its own, which starts out the same and then goes its own way. */
import * as box from '../box.js';
import { canWave, EFFECTS, MIX_CONTROLS } from '../controls.js';
import { MIX_DEFAULTS } from '../patches.js';
import { OWN } from '../../audio/own.js';
import { choices, h } from './dom.js';
import { effectChoice, foldCard, onlyWhen, UNITS } from './effect-parts.js';
import { makeKnob } from './knob.js';
import { lfoSheet } from './lfo-sheet.js';

export const OWN_UNITS = UNITS.filter(([key]) => OWN.includes(key));

export function makeOwnEffects(i, openSheet) {
  const { type } = box.track(i), fx = () => box.fxOf(i), owns = () => box.track(i).own || [];
  const cards = OWN_UNITS.map(([key, title, , names, , state]) => {
    const mix = `mix.${key}`, amount = makeKnob({ ...MIX_CONTROLS[mix], ...(type === 'drums' && { label: `${title}, all drums` }), get: () => box.track(i) ? box.amount(i, key) : 0, set: v => box.setAmount(i, key, v), reset: () => type === 'drums' && !box.whole(key) ? box.amountDefault(key) : MIX_DEFAULTS[type][key], hold: canWave(type, mix) ? () => openSheet(lfoSheet(i, mix, openSheet)) : null, say: box.say });
    const which = choices(`${title} of this track`, [['mix', 'As on Mix'], ['own', 'Its own']], v => { box.setOwn(i, key, v === 'own'); box.say(title, v === 'own' ? 'Its own' : 'As on Mix'); }), grid = h('div', { class: 'knobs' });
    let parts = [], built = false;
    const control = k => {
      const c = EFFECTS[k], get = () => fx()[k], name = `fx.${k}`; if (c.kind !== 'knob') return effectChoice(k, get, v => box.setFx(i, k, v));
      const el = makeKnob({ ...c, get, set: v => box.setFx(i, k, v), reset: () => box.project().effects[k], hold: () => openSheet(lfoSheet(i, name, openSheet)), say: box.say }); el.control = name; return el;
    };
    // The settings are only made once they are looked at, and only there for an effect that is the track's own
    const fill = () => { const own = box.hasOwn(i, key); if (own && !built) { built = true; parts = names.map(k => onlyWhen(k, control(k), fx, owns)); grid.append(...parts); } grid.hidden = !own; which.show(own ? 'own' : 'mix'); if (own) parts.forEach(p => p.show()); };
    const card = foldCard(`own.${key}`, title, () => box.hasOwn(i, key) ? `Its own: ${state(fx())}` : 'As on Mix', amount, [which, grid], () => fill()), { show } = card;
    card.show = () => { show(); amount.show(); card.sync(); if (card.open) fill(); };
    const at = (now, name) => now && box.lfoOf(i, name) ? now[name] ?? null : null;
    card.wave = now => { amount.wave(at(now, mix)); if (card.open) parts.forEach(p => p.wave?.(at(now, p.control))); }; return card;
  });
  return { el: h('div', { class: 'ownfx' }, h('h3', {}, 'Effects, shared or its own'), cards.map(c => c.el)), show: () => cards.forEach(c => c.show()), wave: now => cards.forEach(c => c.wave(now)) };
}
