/* One pad at a time: which part of the sound plays, and how. */
import * as box from '../box.js';
import { sampleOf } from '../samples.js';
import { equalSlices, hitSlices, lengthOf } from '../sampling.js';
import { h, pressed } from './dom.js';
import { makeSampling } from './sampling-sheet.js';
import { drawSample } from './wave.js';

const FIELDS = ['tune', 'tone', 'decay', 'level'];

export function makePadEditor(i, openSheet, forget, control) {
  let pad = 0;
  const count = box.track(i).samples.length, key = f => `pad${pad + 1}.${f}`, sound = () => box.track(i).samples[pad];
  const pick = h('div', { class: 'padpick', role: 'group', 'aria-label': 'Pads' }, Array.from({ length: count }, (_, n) => h('button', { type: 'button', 'aria-label': `Pad ${n + 1}`, onpointerdown: () => { box.noteOn(i, n); choose(n); }, onpointerup: () => box.noteOff(i, n), onpointercancel: () => box.noteOff(i, n), onclick: e => { if (e.detail === 0) choose(n); } }, String(n + 1))));
  const canvas = h('canvas'), first = h('i'), last = h('i'), wave = h('div', { class: 'wave' }, canvas, first, last), title = h('h3'), panel = h('div', { class: 'padpanel' });

  // Trim: the nearer edge follows the finger
  let edge = null;
  const at = e => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); }, value = f => box.track(i).patch[key(f)];
  const move = e => {
    const x = at(e), v = edge === 'start' ? Math.min(x, value('end') - .002) : Math.max(x, value('start') + .002), s = sampleOf(sound().id);
    box.setControl(i, key(edge), Math.max(0, Math.min(1, v))); show(); box.say(edge === 'start' ? 'Starts at' : 'Ends at', `${(v * lengthOf(s)).toFixed(2)} s`);
  };
  wave.onpointerdown = e => { if (!sound() || edge) return; const x = at(e); edge = Math.abs(x - value('start')) <= Math.abs(x - value('end')) ? 'start' : 'end'; wave.setPointerCapture(e.pointerId); move(e); };
  wave.onpointermove = e => { if (edge && wave.hasPointerCapture(e.pointerId)) move(e); };
  wave.onpointerup = wave.onpointercancel = () => { if (!edge) return; edge = null; if (box.live.recording) return; box.noteOn(i, pad); setTimeout(() => box.noteOff(i, pad), 500); };

  function sliceSheet() {
    const p = pad, room = count - p, s = sampleOf(sound().id), a = value('start'), b = value('end');
    const cut = parts => () => { if (parts.length < 2) return box.say('Found only one hit', 'Try equal parts'); box.slicePad(i, p, parts); document.dispatchEvent(new Event('close-sheet')); box.say('Sliced', `Pads ${p + 1} to ${p + Math.min(room, parts.length)}`); };
    return { el: h('div', { class: 'tools' }, h('h2', {}, 'Slice'), h('p', {}, `The parts go on pad ${p + 1} and the pads after it, replacing what is there. Undo brings it back.`),
      h('div', { class: 'toolgrid' }, [2, 4, 8, 12].filter(n => n <= room).map(n => h('button', { type: 'button', onclick: cut(equalSlices(a, b, n)) }, `${n} equal parts`)), h('button', { type: 'button', onclick: () => cut(hitSlices(s, a, b, room))() }, 'By hits'))) };
  }
  function build() {
    forget(); [...pick.children].forEach((b, n) => pressed(b, n === pad));
    const fill = h('button', { type: 'button', class: sound() ? '' : 'main', onclick: () => openSheet(makeSampling(i, pad)) }, sound() ? 'New sound' : 'Record or open a sound');
    panel.replaceChildren(...(sound() ? [h('div', { class: 'mixrow four' }, FIELDS.map(f => control(key(f)))), h('div', { class: 'toolgrid two' }, control(key('mode')), control(key('back'))),
      h('div', { class: 'toolgrid' }, fill, pad < count - 1 ? h('button', { type: 'button', onclick: () => openSheet(sliceSheet()) }, 'Slice') : null, h('button', { type: 'button', onclick: () => { box.clearPad(i, pad); box.say('Cleared', `Pad ${pad + 1}`); } }, 'Clear pad'))] : [fill]));
    built = sound()?.id;
  }
  let built;
  const choose = n => { if (n === pad) return; pad = n; build(); show(); };
  const show = () => {
    if (built !== sound()?.id) { build(); panel.querySelectorAll('.knob,.flip,.pick').forEach(e => e.show?.()); }
    const s = sound(); title.textContent = s ? s.name : `Pad ${pad + 1} is empty`; wave.hidden = !s; [...pick.children].forEach((b, n) => b.classList.toggle('filled', !!box.track(i).samples[n]));
    if (s) { drawSample(canvas, s.id, box.track(i).patch, pad); first.style.left = `${value('start') * 100}%`; last.style.left = `${value('end') * 100}%`; }
  };
  return { el: h('div', { class: 'padeditor' }, pick, title, wave, panel), build, show };
}
