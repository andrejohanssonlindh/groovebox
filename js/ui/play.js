/* Play: pads for the drums, keys for Glöd. */
import * as box from '../box.js';
import { SOUND_KEYS, SOUND_NAMES } from '../controls.js';
import { h, pressed } from './dom.js';
import { makeKeyboard } from './keyboard.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');

function makePads(i) {
  const pads = SOUND_KEYS.map((s, n) => {
    const pad = h('button', { class: 'pad', type: 'button' }, h('span', {}, SOUND_NAMES[s]));
    const strike = () => { box.noteOn(i, n); pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); };
    pad.onpointerdown = strike; pad.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); strike(); } };
    return pad;
  });
  return { el: h('div', { class: 'view pads' }, pads), show() {}, update(what) {
    if (what !== 'step' || !box.live.playing || !box.saved().audible(i)) return;
    const now = box.patternOf(i)?.steps[box.live.steps[i]]; pads.forEach((p, n) => p.classList.toggle('sounding', !!now?.notes.some(x => x.n === n)));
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

export const makePlay = i => box.track(i).type === 'drums' ? makePads(i) : makeKeys(i);
