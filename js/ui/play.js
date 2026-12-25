/* Play: pads for drums and samples, keys for the synths. */
import * as box from '../box.js';
import { noteName, rowName, TRACKS } from '../controls.js';
import { CHORDS, chordName } from '../harmony.js';
import { choices, h, pressed } from './dom.js';
import { allowed, keyName, keySheet, keySignature, notesFor } from './key.js';
import { makeKeyboard } from './keyboard.js';
import { makeSampling } from './sampling-sheet.js';
import { drawSample } from './wave.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');

/* Drums and samples: large pads. An empty sampler pad opens the ways to fill it. */
function makePads(i, openSheet) {
  const { type } = box.track(i), sampler = type === 'sampler';
  const pads = Array.from({ length: TRACKS[type].rows }, (_, n) => {
    const name = h('span'), wave = sampler ? h('canvas') : null, pad = h('button', { class: 'pad', type: 'button' }, wave, name); Object.assign(pad, { label_: name, wave });
    let finger = null; const empty = () => sampler && !box.track(i).samples[n];
    const strike = () => { box.noteOn(i, n); pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); }, lift = e => { if (e.pointerId === finger) { finger = null; box.noteOff(i, n); } };
    pad.onpointerdown = e => { if (empty() || finger !== null) return; finger = e.pointerId; pad.setPointerCapture(finger); strike(); };
    pad.onpointerup = pad.onpointercancel = lift;
    pad.onclick = () => { if (empty()) openSheet(makeSampling(i, n)); };
    pad.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !empty()) { e.preventDefault(); strike(); } };
    pad.onkeyup = e => { if (e.key === 'Enter' || e.key === ' ') box.noteOff(i, n); };
    return pad;
  });
  const show = () => pads.forEach((pad, n) => {
    const on = !sampler || box.track(i).samples[n]; pad.label_.textContent = on ? rowName(box.track(i), n) : `+ Pad ${n + 1}`; pad.classList.toggle('empty', !on);
    if (sampler) drawSample(pad.wave, on?.id, box.track(i).patch, n);
  });
  return { el: h('div', { class: `view pads${sampler ? ' twelve' : ''}` }, pads), show, update(what) {
    if (what === 'pads' || what === 'project' || what === 'patch') show();
    if (what !== 'step') return;
    const now = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; pads.forEach((p, n) => p.classList.toggle('sounding', !!now?.notes.some(x => x.n === n)));
  } };
}

/* Label for a key: its chord while chords are on, else its name where that helps */
export const keyLabel = i => n => { const { chord, lock } = box.project(), chords = box.track(i).type === 'poly' && chord !== 'single'; return !lock ? (n % 12 ? '' : noteName(n)) : chords ? chordName(notesFor(i, n)) || noteName(n) : noteName(n); };
/* One key plays one note or a whole chord, on the synth with chords */
export const makeChordPick = i => { const el = choices('One finger plays', Object.entries(CHORDS).map(([id, c]) => [id, c.name]), v => { box.setClock({ chord: v }); box.say('One finger plays', CHORDS[v].name); }); el.show(box.project().chord); return el; };
export const keyButton = openSheet => { const el = h('button', { type: 'button', class: 'keyname', onclick: () => openSheet(keySheet()) }); el.show = () => { el.textContent = keyName(); }; el.show(); return el; };

function makeKeys(i, openSheet) {
  const poly = box.track(i).type === 'poly', playing = new Map(), chords = new Map(); // how many fingers are on each note, and what each key started
  const start = n => { if (chords.has(n)) return; const notes = notesFor(i, n); chords.set(n, notes); for (const x of notes) { const c = playing.get(x) || 0; playing.set(x, c + 1); if (!c) box.noteOn(i, x); } if (notes.length > 1) box.say(chordName(notes) || 'Chord', notes.map(noteName).join(' ')); };
  const stop = n => { for (const x of chords.get(n) || []) { const c = playing.get(x) - 1; if (c) playing.set(x, c); else { playing.delete(x); box.noteOff(i, x); } } chords.delete(n); };
  let octave = box.track(i).type === 'fold' ? 4 : 3, signature = '', latch = false, board = null; const latched = new Set(), down = new Set();
  const lights = () => { const s = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; board.light(new Set([...playing.keys(), ...(s ? s.notes.map(x => x.n) : [])])); };
  const press = n => {
    if (latch && down.size === 0) { for (const m of latched) if (m !== n) stop(m); const again = latched.has(n); latched.clear(); if (again) { stop(n); lights(); return; } }
    down.add(n); start(n); lights();
  };
  const lift = n => { if (!down.delete(n)) return; if (latch) latched.add(n); else stop(n); lights(); };
  const quiet = () => { for (const n of [...down, ...latched]) stop(n); down.clear(); latched.clear(); };
  const reading = h('output'), hold = h('button', { type: 'button', onclick: () => { latch = !latch; if (!latch) { for (const n of latched) stop(n); latched.clear(); } pressed(hold, latch); lights(); } }, 'Hold');
  const knob = h('i'), strip = h('div', { class: 'bend', 'aria-hidden': 'true' }, h('span', {}, 'Bend'), knob); let finger = null;
  const bendTo = x => { knob.style.transform = `translateX(${x * 50}cqw)`; box.bend(i, x); };
  const bendAt = e => { const r = strip.getBoundingClientRect(); bendTo(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width * 2 - 1) * 1.1))); };
  strip.onpointerdown = e => { if (finger !== null) return; finger = e.pointerId; strip.setPointerCapture(finger); bendAt(e); };
  strip.onpointermove = e => { if (e.pointerId === finger) bendAt(e); };
  strip.onpointerup = strip.onpointercancel = e => { if (e.pointerId === finger) { finger = null; bendTo(0); } };
  const shiftBy = d => { octave = Math.max(1, Math.min(5, octave + d)); build(); };
  const holder = h('div', { class: 'holder' }), key = keyButton(openSheet), pick = poly ? makeChordPick(i) : null;
  const el = h('div', { class: 'view keys' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => shiftBy(-1) }, '−'), reading, h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => shiftBy(1) }, '+'), hold, strip), h('div', { class: 'row harmony' }, key, pick), holder);
  function build() {
    quiet(); const { lock, key: root } = box.project(), c = (octave + 1) * 12 + (lock ? root > 6 ? root - 12 : root : 0); signature = keySignature(); key.show(); pick?.show(box.project().chord);
    board = makeKeyboard(wide.matches ? [[c, c + 24]] : [[c + 12, c + 24], [c, c + 12]], { press, lift, only: lock ? allowed : null, label: keyLabel(i) });
    holder.replaceChildren(board); reading.textContent = `Octave ${octave}`; pressed(hold, latch); lights();
  }
  wide.addEventListener('change', build); build();
  return { el, show() { if (signature !== keySignature()) build(); else lights(); }, hide() { for (const n of down) stop(n); down.clear(); }, update(what) { if (what === 'step') lights(); else if ((what === 'clock' || what === 'project') && signature !== keySignature()) build(); } };
}

export const makePlay = (i, openSheet) => TRACKS[box.track(i).type].rows ? makePads(i, openSheet) : makeKeys(i, openSheet);
