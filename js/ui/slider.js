/* A lying-down fader with its name inside. It moves by as much as the finger does, so touching it never makes a jump,
   and dragging up or down over it scrolls the page. Double-tap to reset. */
import { buzz, h } from './dom.js';

export function makeSlider({ label, name = label, read, get, set, reset, say }) {
  const fill = h('i'), el = h('div', { class: 'slider', role: 'slider', tabindex: 0, 'aria-label': name, 'aria-valuemin': 0, 'aria-valuemax': 1 }, fill, h('span', {}, label));
  let id = null, x = 0, from = 0, moving = false, last = 0;
  const put = v => { v = Math.max(0, Math.min(1, v)); if (v !== get()) set(v); el.show(); say(name, read(v)); };
  el.onpointerdown = e => { if (id !== null) return; id = e.pointerId; x = e.clientX; from = get(); moving = false; el.setPointerCapture(id); };
  el.onpointermove = e => { if (e.pointerId !== id) return; const d = e.clientX - x; if (!moving && Math.abs(d) > 5) { moving = true; x = e.clientX; el.classList.add('held'); return; } if (moving) put(from + (e.clientX - x) / el.clientWidth); };
  el.onpointerup = el.onpointercancel = e => {
    if (e.pointerId !== id) return; id = null; el.classList.remove('held');
    if (!moving && e.type === 'pointerup') { say(name, read(get())); if (e.timeStamp - last < 350) { put(reset()); buzz(12); last = 0; } else last = e.timeStamp; }
  };
  el.onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); put(get() + d / 50); } };
  el.show = () => { const v = get(); fill.style.transform = `scaleX(${v})`; el.setAttribute('aria-valuenow', +v.toFixed(3)); el.setAttribute('aria-valuetext', read(v)); };
  el.show(); return el;
}
