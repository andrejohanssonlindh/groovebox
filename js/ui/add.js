/* Choosing an instrument: for a new track, or in place of the one a track has. */
import * as box from '../box.js';
import { TRACKS } from '../controls.js';
import { hasGroove } from '../patches.js';
import { h } from './dom.js';

const ABOUT = { drums: 'Kick, snare, hats, toms: eight drum sounds', glod: 'Round and warm. Bass and leads', fold: 'Bright and metallic. Bells and plucks', poly: 'Soft pads and whole chords from one finger', sampler: 'Record anything and play it on pads, on keys or as grains', veck: 'Folds a wave. Drifting pads, chords and basses' };
const kinds = Object.keys(ABOUT), about = type => h('div', {}, h('h3', {}, TRACKS[type].name), h('p', {}, ABOUT[type]));

/* go(i) opens the new track */
export const makePicker = go => h('div', { class: 'picker' }, kinds.map((type, n) => {
  const add = groove => () => { const at = box.addTrack(type, groove); if (at >= 0) go(at); };
  return h('section', { class: `hue${n}` }, about(type), h('button', { type: 'button', class: 'strong', onclick: add(false) }, hasGroove(type) ? 'Empty' : 'Add'), hasGroove(type) ? h('button', { type: 'button', class: 'strong', onclick: add(true) }, 'With a groove') : null);
}));
export const addSheet = go => ({ el: h('div', { class: 'tools' }, h('h2', {}, 'Add a track'), makePicker(go)) });
export function swapSheet(i, done) {
  return { el: h('div', { class: 'tools' }, h('h2', {}, `Play ${box.titleOf(i)} with another instrument`), h('div', { class: 'picker' }, kinds.filter(type => type !== box.track(i).type).map(type => h('section', { class: `hue${kinds.indexOf(type)}` }, about(type), h('button', { type: 'button', class: 'strong', onclick: () => { done(); box.swapInstrument(i, type); } }, 'Use this'))))) };
}
