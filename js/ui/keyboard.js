/* Piano keys, one or more rows. Each finger is followed on its own and can slide between keys. */
import { noteName } from '../controls.js';
import { h } from './dom.js';

const isBlack = n => [1, 3, 6, 8, 10].includes(n % 12);

/* rows: [[lowest, highest], ...] from the top. press(note) and lift(note) are called once per key, however many fingers are on it. */
export function makeKeyboard(rows, { press, lift = () => {}, slide = true }) {
  const keys = new Map(), fingers = new Map();
  const el = h('div', { class: 'keyboard' }, rows.map(([low, high]) => {
    const whites = []; for (let n = low; n <= high; n++) if (!isBlack(n)) whites.push(n);
    const row = h('div', { class: 'manual' }); let w = 0;
    for (let n = low; n <= high; n++) {
      const black = isBlack(n), key = h('button', { class: black ? 'black' : 'white', type: 'button', data: { note: n }, 'aria-label': noteName(n) }, black || n % 12 ? '' : noteName(n));
      key.style.left = `${(black ? w - .32 : w) / whites.length * 100}%`; key.style.width = `${(black ? .64 : 1) / whites.length * 100}%`;
      if (!black) w++;
      keys.set(n, key); row.append(key);
    }
    return row;
  }));
  const others = (id, n) => [...fingers].some(([k, v]) => k !== id && v === n);
  const move = (id, n) => { const was = fingers.get(id); if (was === n) return; fingers.set(id, n); if (n !== null && !others(id, n)) press(n); if (was !== null && was !== undefined && !others(id, was)) lift(was); };
  const under = e => { const k = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-note]'); return k && el.contains(k) ? +k.dataset.note : null; };
  el.onpointerdown = e => { const k = e.target.closest('[data-note]'); if (!k) return; el.setPointerCapture(e.pointerId); move(e.pointerId, +k.dataset.note); };
  el.onpointermove = e => { if (slide && fingers.has(e.pointerId)) move(e.pointerId, under(e)); };
  el.onpointerup = el.onpointercancel = e => { if (fingers.has(e.pointerId)) { move(e.pointerId, null); fingers.delete(e.pointerId); } };
  el.onkeydown = e => { const k = e.target.closest('[data-note]'); if (k && (e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); press(+k.dataset.note); } };
  el.onkeyup = e => { const k = e.target.closest('[data-note]'); if (k && (e.key === 'Enter' || e.key === ' ')) lift(+k.dataset.note); };
  el.light = notes => { for (const [n, k] of keys) k.classList.toggle('down', notes.has(n)); };
  el.fingersDown = () => [...fingers.values()].filter(n => n !== null).length;
  return el;
}
