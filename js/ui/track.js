/* The page of one track: its knobs above, its steps and keys or pads below, all at once, so that one hand can play while the other turns.
   Everything on it belongs to this track only. */
import * as box from '../box.js';
import { FACTORY } from '../patches.js';
import * as P from '../patterns.js';
import { swapSheet } from './add.js';
import { rowName } from '../controls.js';
import { chartSheet } from './chart-sheet.js';
import { choices, h, pressed, tapOrHold } from './dom.js';
import { makeMany } from './many.js';
import { makePanel } from './panel.js';
import { makeSurface } from './surface.js';

const close = () => document.dispatchEvent(new Event('close-sheet'));
const sounds = i => { const { type } = box.track(i); return [...FACTORY[type], ...box.saved().userPatches.filter(u => u.type === type)]; };

export function makeTrackPage(i, openSheet, go) {
  const { type, colour } = box.track(i), chosen = { sound: 0, at: null, many: null }; // the drum or pad that the knobs and steps are about, and the one step the knobs are about, if any; and the steps that are chosen to change them together
  const panel = makePanel(i, chosen, openSheet), edit = () => openSheet(editSheet(i, openSheet, () => many.start([]))), many = makeMany(i, chosen, { page: () => surface.page(), knobs: steps => setKnobs(steps[0], steps), changed: () => arrange() });
  const surface = makeSurface(i, chosen, openSheet, edit, () => panel.busy() ? false : (setKnobs(null), panel.build(), many.show(), true), step => setKnobs(step), many);
  const patch = h('small'), name = h('button', { type: 'button', class: 'name', onclick: () => openSheet(trackSheet(i, openSheet, go)) }, h('b', {}, box.titleOf(i)), patch);
  const step = d => { const all = sounds(i), at = all.findIndex(p => p.name === box.track(i).patchName); box.loadPatch(i, all[(at + d + all.length) % all.length]); };
  const mute = h('button', { type: 'button', class: 'mute' }); tapOrHold(mute, { tap: () => box.toggleMute(i), hold: () => box.toggleSolo(i), ms: 380 });
  const head = h('div', { class: 'head' }, name, type === 'sampler' ? null : [h('button', { type: 'button', 'aria-label': 'Sound before this one', onclick: () => step(-1) }, '‹'), h('button', { type: 'button', 'aria-label': 'Next sound', onclick: () => step(1) }, '›')], mute, h('button', { type: 'button', class: 'strong', onclick: edit }, 'Edit'));
  // Knobs for one step: the same page, with the head saying what is going on until Done
  const which = h('b'), about = h('small'), stepHead = h('div', { class: 'stephead', hidden: true }, h('p', { class: 'which', role: 'status' }, which, about), h('button', { type: 'button', onclick: () => { box.clearLocks(i, chosen.at); box.say(which.textContent, 'All reset'); } }, 'Reset'), h('button', { type: 'button', class: 'strong', onclick: () => setKnobs(null) }, 'Done'));
  const el = h('div', { class: 'view track' }, stepHead, head, panel.el, surface.el);
  /* Which head is on top, and whether the knobs or what can be done to many steps is below it */
  function arrange() { const on = many.on(); head.hidden = !!chosen.at || on; stepHead.hidden = !chosen.at; panel.el.hidden = on; if (!on) { many.head.remove(); many.el.remove(); } else if (!many.el.isConnected) { head.before(many.head); panel.el.after(many.el); } el.classList.toggle('stepping', !!chosen.at || on); surface.steps(); }
  function setKnobs(step, steps = null) {
    if (step === null && !chosen.at) return; const rows = ['drums', 'sampler'].includes(type), was = chosen.at;
    chosen.at = step === null ? null : { slot: box.slotOf(i), step, sound: rows ? chosen.sound : null, ...(steps?.length > 1 && { steps }) }; arrange(); about.textContent = `Only ${chosen.at?.steps ? 'these steps' : 'this step'}. Hold a knob to reset it`;
    if (chosen.at) which.textContent = `${chosen.at.steps ? `${steps.length} steps` : P.stepName(step)}${rows ? `, ${rowName(box.track(i), chosen.sound)}` : ''}`; panel.build(); if (!was !== !chosen.at) panel.el.scrollTop = 0; surface.show(); if (chosen.at) box.tryStep(i, chosen.at);
  }
  const stillThere = () => { if (chosen.at && (chosen.at.slot !== box.slotOf(i) || !box.hitsAt(i, chosen.at).length)) setKnobs(null); };
  const showHead = () => { const t = box.track(i); patch.textContent = type === 'sampler' ? 'Your own sounds ▾' : `${t.patchName} ▾`; pressed(mute, t.muted); mute.textContent = t.solo ? 'Solo' : t.muted ? 'Muted' : 'Mute'; mute.classList.toggle('solo', t.solo); };
  return {
    el, take: surface.take, hide() { surface.quiet(); setKnobs(null); many.stop(); }, back() { if (chosen.at) { setKnobs(null); return true; } const on = many.on(); many.stop(); return on; }, wave: panel.wave, show() { showHead(); panel.show(); surface.show(); },
    update(what) { if (what !== 'step') stillThere(); if (what === 'patch' || what === 'mix') showHead(); panel.update(what); many.update(what); surface.update(what); }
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

/* What is done less often to the variation that is playing. choose() leads to choosing steps, on the page of the track. */
export function editSheet(i, openSheet, choose = null) {
  const rows = ['drums', 'sampler'].includes(box.track(i).type), edit = (label, fn) => () => { if (P.isEmpty(box.patternOf(i))) return box.say('This one is empty'); box.editPattern(i, label, fn); box.say(label); };
  const b = (label, onclick) => h('button', { type: 'button', onclick }, label), paste = b('Paste', () => box.pastePattern(i)), title = h('h2'), remove = b('', () => { close(); box.removeVariation(i); });
  const bars = choices('Length in bars', P.BARS.map(n => [n, String(n)]), v => { box.editPattern(i, 'Length', p => P.setBars(p, +v)); box.say('Length', `${v} bar${v > 1 ? 's' : ''}`); });
  const el = h('div', { class: `tools hue${box.track(i).colour}` }, title, h('div', { class: 'length' }, h('span', {}, 'Bars long'), bars), b('Show its notes, step by step', () => openSheet(chartSheet(i))),
    h('div', { class: 'toolgrid' }, choose && b('Choose steps', () => { close(); choose(); }), b('Copy', () => { box.copyPattern(i); show(); }), paste, b('Clear', edit('Clear', () => null)), b('Shift left', edit('Shift left', p => P.shift(p, -1))), b('Shift right', edit('Shift right', p => P.shift(p, 1))), b('Thin out', edit('Thin out', p => P.thin(p))),
      b('Stir a little', edit('Stir', p => P.stir(p, rows))), b('New empty one', () => { box.startEmpty(i); show(); })), remove);
  const show = () => { if (!box.track(i)) return; title.textContent = `Variation ${P.LETTERS[box.slotOf(i)]}`; bars.show(box.patternOf(i)?.bars || 1); paste.disabled = !box.canPaste(i); remove.textContent = `Remove variation ${P.LETTERS[box.slotOf(i)]}`; remove.disabled = !box.canRemove(i); };
  show(); return { el, show };
}
