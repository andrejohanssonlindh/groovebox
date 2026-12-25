/* Small helpers for building the screens. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v; else if (k === 'data') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el[k] = v; else if (k === 'hidden' || k === 'disabled' || k === 'value' || k === 'type' || k === 'checked') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined)); return el;
}
export const icon = (path, extra = '') => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}>${path}</svg>`; return t.content.firstChild; };
export const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* no motor */ } };
export const pressed = (el, on) => el.setAttribute('aria-pressed', !!on);

/* A tap does one thing and holding does another. Holding ends with release(). */
export function tapOrHold(el, { tap, hold, release = () => {}, ms = 280 }) {
  let id = null, timer = 0, held = false;
  el.addEventListener('pointerdown', e => {
    if (id !== null) return;
    id = e.pointerId; held = false; el.setPointerCapture(id);
    timer = setTimeout(() => { held = true; buzz(12); hold(); }, ms);
  });
  const end = e => {
    if (e.pointerId !== id) return;
    id = null; clearTimeout(timer);
    if (held) release(); else if (e.type === 'pointerup') { const r = el.getBoundingClientRect(); if (e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12) tap(); }
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); tap(); } });
}

/* One choice out of a few, side by side */
export function choices(label, options, choose) {
  const buttons = options.map(([value, text]) => h('button', { type: 'button', role: 'radio', data: { value }, onclick: () => choose(value) }, text));
  const el = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': label }, buttons);
  el.show = value => buttons.forEach(b => b.setAttribute('aria-checked', b.dataset.value === String(value)));
  return el;
}
