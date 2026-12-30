/* One pad at a time: which part of the sound plays, and how. */
import * as box from '../box.js';
import { GRAINS, STRETCH, TAPE } from '../../audio/instruments/sampler.js';
import { noteName } from '../controls.js';
import { sampleOf } from '../samples.js';
import { equalSlices, hitSlices, lengthOf } from '../sampling.js';
import { choices, h, pressed } from './dom.js';
import { makeSampling } from './sampling-sheet.js';
import { drawSample } from './wave.js';

const NEAR = 40; // pixels from an edge that still take hold of it
export const WAYS = [
  [TAPE, 'Tape', 'Higher is faster and shorter, like tape.', ['tune', 'fine', 'tone', 'level', 'atk', 'decay', 'rel'], ['mode', 'cut', 'back']],
  [STRETCH, 'Stretch', 'Every key lasts as long. It can follow the tempo.', ['tune', 'fine', 'pace', 'level', 'tone', 'atk', 'decay', 'rel'], ['fit', 'mode', 'cut', 'back']],
  [GRAINS, 'Grains', 'Small pieces. Hold a key and drag across the sound.', ['place', 'travel', 'size', 'dense', 'scatter', 'sparkle', 'width', 'level', 'tune', 'tone', 'atk', 'rel'], ['cut', 'back']]
];

/* control(name) makes a knob; chosen() is the pad to show */
export function makePadEditor(i, openSheet, control, chosen) {
  let pad = chosen(), way = null, zoomed = false, view = [0, 1];
  const count = box.track(i).samples.length, key = f => `pad${pad + 1}.${f}`, sound = () => box.track(i).samples[pad], value = f => box.track(i).patch[key(f)];
  const canvas = h('canvas'), first = h('i'), last = h('i'), place = h('u'), wave = h('div', { class: 'wave' }, canvas, first, last, place), title = h('h3'), panel = h('div', { class: 'padpanel' });
  const zoom = h('button', { type: 'button', class: 'zoom', onclick: () => { zoomed = !zoomed; look(); show(); } }, 'Zoom');
  /* What the wave shows: all of the sound or, zoomed, the part that plays with a little on each side */
  const look = () => { const a = value('start'), b = value('end'), edge = (b - a) * .12; view = zoomed ? [Math.max(0, a - edge), Math.min(1, b + edge)] : [0, 1]; };

  /* Trim. Whatever is nearest is moved as far as the finger moves, from wherever the finger is, so nobody has to reach for the edge of the screen,
     where Android goes back. In between the edges the whole part is moved or, with grains, the place they come from. */
  let grip = null, finger = null, fromX = 0, was = null;
  const inside = () => Math.max(1e-4, value('end') - value('start')), placeAt = () => value('start') + inside() * box.valueNow(i, key('place'));
  const move = e => {
    const by = (e.clientX - fromX) / wave.clientWidth * (view[1] - view[0]), s = sampleOf(sound().id), least = Math.min(.002, .02 / lengthOf(s)), at = v => `${(v * lengthOf(s)).toFixed(zoomed ? 3 : 2)} s`;
    if (grip === 'start') { const v = Math.max(0, Math.min(was.end - least, was.start + by)); box.setControl(i, key('start'), v); box.say('Starts at', at(v)); }
    else if (grip === 'end') { const v = Math.min(1, Math.max(was.start + least, was.end + by)); box.setControl(i, key('end'), v); box.say('Ends at', at(v)); }
    else if (grip === 'place') { const v = Math.max(0, Math.min(1, was.place + by / inside())); box.setControl(i, key('place'), v); box.say('Place', at(value('start') + inside() * v)); }
    else { const d = Math.max(-was.start, Math.min(1 - was.end, by)); box.movePart(i, pad, was.start + d, was.end + d); box.say('Plays', `${at(was.start + d)} to ${at(was.end + d)}`); }
    show();
  };
  wave.onpointerdown = e => {
    if (!sound() || finger !== null) return; const r = wave.getBoundingClientRect(), x = e.clientX - r.left, px = v => (v - view[0]) / (view[1] - view[0]) * r.width, a = Math.abs(x - px(value('start'))), b = Math.abs(x - px(value('end'))), middle = x > px(value('start')) && x < px(value('end'));
    const grains = Math.round(value('way')) === GRAINS; grip = middle && Math.min(a, b) > NEAR && (grains || value('end') - value('start') < .98) ? grains ? 'place' : 'part' : a <= b ? 'start' : 'end';
    if (grip === 'place') { box.grab(i, key('place')); was = { place: Math.max(0, Math.min(1, (view[0] + x / r.width * (view[1] - view[0]) - value('start')) / inside())) }; } else was = { start: value('start'), end: value('end') };
    finger = e.pointerId; fromX = e.clientX; box.rootOf(i, pad); box.settle(false); wave.setPointerCapture(finger); wave.classList.add('held'); if (grip === 'place') move(e);
  };
  wave.onpointermove = e => { if (e.pointerId === finger) move(e); };
  wave.onpointerup = wave.onpointercancel = e => {
    if (e.pointerId !== finger) return; finger = null; box.settle(true); wave.classList.remove('held'); if (grip === 'place') { box.letGo(i, key('place')); return; }
    look(); show(); if (box.live.recording) return; const n = pad; box.noteOn(i, n); setTimeout(() => box.noteOff(i, n), 500);
  };

  function sliceSheet() {
    const p = pad, room = count - p, s = sampleOf(sound().id), a = value('start'), b = value('end');
    const cut = parts => () => { if (parts.length < 2) return box.say('Found only one hit', 'Try equal parts'); box.slicePad(i, p, parts); document.dispatchEvent(new Event('close-sheet')); box.say('Sliced', `Pads ${p + 1} to ${p + Math.min(room, parts.length)}`); };
    return { el: h('div', { class: 'tools' }, h('h2', {}, 'Slice'), h('p', {}, `The parts go on pad ${p + 1} and the pads after it, replacing what is there. Undo brings it back.`),
      h('div', { class: 'toolgrid' }, [2, 4, 8, 12].filter(n => n <= room).map(n => h('button', { type: 'button', onclick: cut(equalSlices(a, b, n)) }, `${n} equal parts`)), h('button', { type: 'button', onclick: () => cut(hitSlices(s, a, b, room))() }, 'By hits'))) };
  }
  // Which note the sound has, so that the keys are in tune with the other tracks
  const note = h('button', { type: 'button', class: 'pick', onclick: () => { box.setControl(i, key('root'), 0); box.say('Its note', `${noteName(box.rootOf(i, pad))}, found by itself`); } }), shiftNote = d => { const tuned = Math.round(value('tune') * 24), v = Math.max(12, Math.min(108, box.rootOf(i, pad) - tuned + d)); box.setControl(i, key('root'), v); box.say('Its note', noteName(v + tuned)); };
  const noteRow = h('div', { class: 'noterow' }, h('button', { type: 'button', 'aria-label': 'Its note, one lower', onclick: () => shiftNote(-1) }, '−'), note, h('button', { type: 'button', 'aria-label': 'Its note, one higher', onclick: () => shiftNote(1) }, '+'));
  const ways = choices('Way of playing', WAYS.map(([v, name]) => [v, name]), v => { box.setControl(i, key('way'), +v); box.say('Plays as', WAYS[v][1]); });

  function build() {
    if (pad !== chosen()) { zoomed = false; pad = chosen(); } way = Math.round(value('way')); look();
    const fill = h('button', { type: 'button', class: sound() ? '' : 'main', onclick: () => openSheet(makeSampling(i, pad, openSheet)) }, sound() ? 'New sound' : 'Record or open a sound'), b = (label, onclick) => h('button', { type: 'button', onclick }, label);
    if (!sound()) return panel.replaceChildren(fill);
    const [, , about, knobs, picks] = WAYS[way];
    panel.replaceChildren(ways, h('p', { class: 'about' }, about), h('div', { class: 'knobs' }, knobs.map(f => control(key(f)))), h('div', { class: `toolgrid picks${picks.length}` }, picks.map(f => control(key(f)))), noteRow,
      h('div', { class: 'toolgrid two' }, fill, pad < count - 1 ? b('Slice', () => openSheet(sliceSheet())) : null, b('Copy pad', () => box.copyPad(i, pad)), b('Clear pad', () => { box.clearPad(i, pad); box.say('Cleared', `Pad ${pad + 1}`); })));
  }
  const show = () => {
    const s = sound(); title.textContent = s ? s.name : `Pad ${pad + 1} is empty`; wave.hidden = zoom.hidden = !s; if (!s) return;
    if (finger === null) look(); pressed(zoom, zoomed); ways.show(Math.round(value('way'))); note.replaceChildren(h('span', {}, value('root') ? 'Its note' : 'Its note, found'), h('b', {}, noteName(box.rootOf(i, pad))));
    drawSample(canvas, s.id, box.track(i).patch, pad, view); const x = v => `${(v - view[0]) / (view[1] - view[0]) * 100}%`;
    first.style.left = x(value('start')); last.style.left = x(value('end')); place.hidden = Math.round(value('way')) !== GRAINS; place.style.left = x(placeAt());
  };
  /* Another way of playing has other knobs */
  const stale = () => !!sound() && Math.round(value('way')) !== way;
  return { el: h('div', { class: 'padeditor' }, h('div', { class: 'padtitle' }, title, zoom), wave, panel), build, show, stale };
}
