/* A round damper: drag up or down, sideways helps a little, double-tap to reset. The value is shown in the readout, clear of the thumb. */
import { buzz, h } from './dom.js';

const TRAVEL = 210; // pixels from one end to the other

export function makeKnob({ label, read, low = 0, high = 1, get, set, reset, start = () => {}, end = () => {}, say }) {
  const dial = h('div', { class: 'dial', role: 'slider', tabindex: 0, 'aria-label': label, 'aria-valuemin': low, 'aria-valuemax': high }, h('i'));
  const el = h('div', { class: 'knob' }, dial, h('span', {}, label.replace(/^Osc \d (.)/, (_, c) => c.toUpperCase())));
  let id = null, x = 0, y = 0, value = 0, moved = 0, lastTap = 0, shown = null;
  const put = v => { v = Math.min(high, Math.max(low, v)); if (v !== value) { if (v === low || v === high) buzz(6); value = v; set(v); el.show(); } say(label, read(v)); };
  dial.onpointerdown = e => { if (id !== null) return; id = e.pointerId; dial.setPointerCapture(id); x = e.clientX; y = e.clientY; moved = 0; value = get(); dial.classList.add('held'); start(); say(label, read(value)); };
  dial.onpointermove = e => {
    if (e.pointerId !== id) return;
    const dy = y - e.clientY, dx = e.clientX - x; x = e.clientX; y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) put(value + (dy + dx * .6) * (high - low) / TRAVEL);
  };
  dial.onpointerup = dial.onpointercancel = e => {
    if (e.pointerId !== id) return;
    if (moved <= 4 && e.type === 'pointerup') { if (e.timeStamp - lastTap < 350) { put(reset()); buzz(12); lastTap = 0; } else lastTap = e.timeStamp; }
    id = null; dial.classList.remove('held'); end(); el.show();
  };
  dial.onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key]; if (d) { e.preventDefault(); value = get(); put(value + d * (high - low) / 100); } };
  el.show = () => {
    const v = id !== null ? value : get(); if (v === shown) return; shown = v;
    dial.style.setProperty('--turn', (v - low) / (high - low)); dial.setAttribute('aria-valuenow', +v.toFixed(3)); dial.setAttribute('aria-valuetext', read(v));
  };
  el.show(); return el;
}
