/* Play: pads for the drums, keys for Glöd. */
import * as box from '../box.js';
import { rowName, TRACKS } from '../controls.js';
import { h, pressed } from './dom.js';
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

function makeKeys(i) {
  let octave = 3, latch = false, board = null; const latched = new Set(), down = new Set();
  const lights = () => { const s = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; board.light(new Set([...down, ...latched, ...(s ? s.notes.map(x => x.n) : [])])); };
  const press = n => {
    if (latch && down.size === 0) { for (const m of latched) if (m !== n) box.noteOff(i, m); const again = latched.has(n); latched.clear(); if (again) { box.noteOff(i, n); lights(); return; } }
    down.add(n); box.noteOn(i, n); lights();
  };
  const lift = n => { if (!down.delete(n)) return; if (latch) latched.add(n); else box.noteOff(i, n); lights(); };
  const quiet = () => { for (const n of [...down, ...latched]) box.noteOff(i, n); down.clear(); latched.clear(); };
  const reading = h('output'), hold = h('button', { type: 'button', onclick: () => { latch = !latch; if (!latch) { for (const n of latched) box.noteOff(i, n); latched.clear(); } pressed(hold, latch); lights(); } }, 'Hold');
  const knob = h('i'), strip = h('div', { class: 'bend', 'aria-hidden': 'true' }, h('span', {}, 'Bend'), knob); let finger = null;
  const bendTo = x => { knob.style.transform = `translateX(${x * 50}cqw)`; box.bend(i, x); };
  const bendAt = e => { const r = strip.getBoundingClientRect(); bendTo(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width * 2 - 1) * 1.1))); };
  strip.onpointerdown = e => { if (finger !== null) return; finger = e.pointerId; strip.setPointerCapture(finger); bendAt(e); };
  strip.onpointermove = e => { if (e.pointerId === finger) bendAt(e); };
  strip.onpointerup = strip.onpointercancel = e => { if (e.pointerId === finger) { finger = null; bendTo(0); } };
  const shiftBy = d => { octave = Math.max(1, Math.min(5, octave + d)); build(); };
  const holder = h('div', { class: 'holder' });
  const el = h('div', { class: 'view keys' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => shiftBy(-1) }, '−'), reading, h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => shiftBy(1) }, '+'), hold, strip), holder);
  function build() {
    quiet(); const c = (octave + 1) * 12;
    board = makeKeyboard(wide.matches ? [[c, c + 24]] : [[c + 12, c + 24], [c, c + 12]], { press, lift });
    holder.replaceChildren(board); reading.textContent = `Octave ${octave}`; pressed(hold, latch); lights();
  }
  wide.addEventListener('change', build); build();
  return { el, show: lights, hide() { for (const n of down) box.noteOff(i, n); down.clear(); }, update(what) { if (what === 'step') lights(); } };
}

export const makePlay = (i, openSheet) => TRACKS[box.track(i).type].rows ? makePads(i, openSheet) : makeKeys(i);
