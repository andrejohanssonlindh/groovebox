/* The effects on a track's page. Each one follows Mix until the track gets its own, which starts out the same and then goes its own way. */
import * as box from '../box.js';
import { EFFECTS, percent } from '../controls.js';
import { MIX_DEFAULTS } from '../patches.js';
import { OWN } from '../../audio/own.js';
import { choices, h } from './dom.js';
import { effectChoice, foldCard, onlyWhen, UNITS } from './effect-parts.js';
import { makeKnob } from './knob.js';
import { lfoSheet } from './lfo-sheet.js';
import { makeSlider } from './slider.js';

export const OWN_UNITS = UNITS.filter(([key]) => OWN.includes(key));

export function makeOwnEffects(i, openSheet) {
  const { type, colour } = box.track(i), fx = () => box.fxOf(i), owns = () => box.track(i).own || [];
  const cards = OWN_UNITS.map(([key, title, , names, , state]) => {
    const amount = makeSlider({ label: 'How much', name: `${box.titleOf(i)} ${title.toLowerCase()}`, read: percent, get: () => box.track(i) ? box.amount(i, key) : 0, set: v => box.setAmount(i, key, v), reset: () => type === 'drums' && key !== 'glitch' ? box.amountDefault(key) : MIX_DEFAULTS[type][key], say: box.say }); amount.classList.add(`hue${colour}`);
    const which = choices(`${title} of this track`, [['mix', 'As on Mix'], ['own', 'Its own']], v => { box.setOwn(i, key, v === 'own'); box.say(title, v === 'own' ? 'Its own' : 'As on Mix'); }), grid = h('div', { class: 'knobs' });
    let parts = [], built = false;
    const control = k => {
      const c = EFFECTS[k], get = () => fx()[k], name = `fx.${k}`; if (c.kind !== 'knob') return effectChoice(k, get, v => box.setFx(i, k, v));
      const el = makeKnob({ ...c, get, set: v => box.setFx(i, k, v), reset: () => box.project().effects[k], hold: () => openSheet(lfoSheet(i, name, openSheet)), say: box.say }); el.control = name; return el;
    };
    // The settings are only made once they are looked at, and only there for an effect that is the track's own
    const fill = () => { const own = box.hasOwn(i, key); if (own && !built) { built = true; parts = names.map(k => onlyWhen(k, control(k), fx, owns)); grid.append(...parts); } grid.hidden = !own; amount.show(); which.show(own ? 'own' : 'mix'); if (own) parts.forEach(p => p.show()); };
    const card = foldCard(`own.${key}`, title, () => { const amountNow = box.amount(i, key) > .005 ? '' : ', turned down'; return (box.hasOwn(i, key) ? `Its own: ${state(fx())}` : 'As on Mix') + amountNow; }, null, [which, amount, grid], () => fill()), { show } = card;
    card.show = () => { show(); card.sync(); if (card.open) fill(); };
    card.wave = now => { if (card.open) parts.forEach(p => p.wave?.(now && box.lfoOf(i, p.control) ? now[p.control] ?? null : null)); }; return card;
  });
  return { el: h('div', { class: 'ownfx' }, h('h3', {}, 'Effects, shared or its own'), cards.map(c => c.el)), show: () => cards.forEach(c => c.show()), wave: now => cards.forEach(c => c.wave(now)) };
}
