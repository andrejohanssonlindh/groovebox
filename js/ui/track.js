/* The page of one track: its knobs above, its steps and keys or pads below, all at once, so that one hand can play while the other turns.
   Everything on it belongs to this track only. */
import * as box from '../box.js';
import { FACTORY } from '../patches.js';
import * as P from '../patterns.js';
import { swapSheet } from './add.js';
import { choices, h, pressed, tapOrHold } from './dom.js';
import { makePanel } from './panel.js';
import { makeSurface } from './surface.js';

const close = () => document.dispatchEvent(new Event('close-sheet'));
const sounds = i => { const { type } = box.track(i); return [...FACTORY[type], ...box.saved().userPatches.filter(u => u.type === type)]; };

export function makeTrackPage(i, openSheet, go) {
  const { type, colour } = box.track(i), chosen = { sound: 0 }; // the drum or pad that the knobs and steps are about
  const panel = makePanel(i, chosen, openSheet), surface = makeSurface(i, chosen, openSheet, () => openSheet(editSheet(i)), () => panel.busy() ? false : (panel.build(), true));
  const patch = h('small'), name = h('button', { type: 'button', class: 'name', onclick: () => openSheet(trackSheet(i, openSheet, go)) }, h('b', {}, box.titleOf(i)), patch);
  const step = d => { const all = sounds(i), at = all.findIndex(p => p.name === box.track(i).patchName); box.loadPatch(i, all[(at + d + all.length) % all.length]); };
  const mute = h('button', { type: 'button', class: 'mute' }); tapOrHold(mute, { tap: () => box.toggleMute(i), hold: () => box.toggleSolo(i), ms: 380 });
  const head = h('div', { class: 'head' }, name, type === 'sampler' ? null : [h('button', { type: 'button', 'aria-label': 'Sound before this one', onclick: () => step(-1) }, '‹'), h('button', { type: 'button', 'aria-label': 'Next sound', onclick: () => step(1) }, '›')], mute, h('button', { type: 'button', class: 'strong', onclick: () => openSheet(editSheet(i)) }, 'Edit'));
  const el = h('div', { class: 'view track' }, head, panel.el, surface.el);
  const showHead = () => { const t = box.track(i); patch.textContent = type === 'sampler' ? 'Your own sounds ▾' : `${t.patchName} ▾`; pressed(mute, t.muted); mute.textContent = t.solo ? 'Solo' : t.muted ? 'Muted' : 'Mute'; mute.classList.toggle('solo', t.solo); };
  return {
    el, hide: surface.quiet, show() { showHead(); panel.show(); surface.show(); },
    update(what) { if (what === 'patch' || what === 'mix') showHead(); panel.update(what); surface.update(what); }
  };
}

/* The track itself: another instrument, a copy, away with it, and its sounds. Opened by its name, here and on Jam. */
export function trackSheet(i, openSheet, go) {
  const { type } = box.track(i), list = h('div', { class: 'patches' }), name = h('input', { type: 'text', maxlength: 24, placeholder: 'Name', 'aria-label': 'Name for this sound', autocomplete: 'off' });
  const remove = p => h('button', { type: 'button', class: 'drop', 'aria-label': `Delete ${p.name}`, onclick: e => { const x = e.currentTarget; if (x.dataset.sure) return box.saved().deletePatch(p); x.dataset.sure = 1; x.textContent = 'Delete?'; setTimeout(() => { delete x.dataset.sure; x.textContent = '×'; }, 2500); } }, '×');
  const show = () => list.replaceChildren(...sounds(i).map(p => { const b = h('button', { type: 'button', onclick: () => { box.loadPatch(i, p); show(); } }, p.name); pressed(b, p.name === box.track(i).patchName); return h('div', {}, b, 'type' in p ? remove(p) : null); }));
  const save = h('form', { class: 'save', onsubmit: e => { e.preventDefault(); let n = name.value.trim(); if (!n) return name.focus(); if (FACTORY[type].some(p => p.name === n)) n += ' 2'; box.saved().savePatch(i, n); name.value = ''; name.blur(); box.say('Saved', n); show(); } }, name, h('button', { class: 'strong' }, 'Save sound'));
  const b = (label, onclick) => h('button', { type: 'button', onclick }, label), own = type === 'sampler';
  show(); return { el: h('div', { class: `tools hue${box.track(i).colour}` }, h('h2', {}, box.titleOf(i)),
    h('div', { class: 'toolgrid' }, b('Swap instrument', () => openSheet(swapSheet(i, close))), b('Copy track', () => { const at = box.copyTrack(i); if (at >= 0) go(at); }), b('Remove track', () => { close(); box.removeTrack(i); })),
    own ? null : [h('h3', {}, type === 'drums' ? 'Drum kits' : 'Sounds'), list, save]), show() { if (box.track(i)) show(); } };
}

/* What is done less often to the variation that is playing */
export function editSheet(i) {
  const rows = ['drums', 'sampler'].includes(box.track(i).type), edit = (label, fn) => () => { if (P.isEmpty(box.patternOf(i))) return box.say('This one is empty'); box.editPattern(i, label, fn); box.say(label); };
  const b = (label, onclick) => h('button', { type: 'button', onclick }, label), paste = b('Paste', () => box.pastePattern(i)), title = h('h2'), remove = b('', () => { close(); box.removeVariation(i); });
  const bars = choices('Length', [['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars']], v => { box.editPattern(i, 'Length', p => P.setBars(p, +v)); box.say('Length', `${v} bar${v > 1 ? 's' : ''}`); });
  const el = h('div', { class: `tools hue${box.track(i).colour}` }, title, bars,
    h('div', { class: 'toolgrid' }, b('Copy', () => { box.copyPattern(i); show(); }), paste, b('Clear', edit('Clear', () => null)), b('Shift left', edit('Shift left', p => P.shift(p, -1))), b('Shift right', edit('Shift right', p => P.shift(p, 1))), b('Thin out', edit('Thin out', p => P.thin(p))),
      b('Stir a little', edit('Stir', p => P.stir(p, rows))), b('New empty one', () => { box.startEmpty(i); show(); })), remove);
  const show = () => { if (!box.track(i)) return; title.textContent = `Variation ${P.LETTERS[box.slotOf(i)]}`; bars.show(box.patternOf(i)?.bars || 1); paste.disabled = !box.canPaste(i); remove.textContent = `Remove variation ${P.LETTERS[box.slotOf(i)]}`; remove.disabled = !box.canRemove(i); };
  show(); return { el, show };
}
