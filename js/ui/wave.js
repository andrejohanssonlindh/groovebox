/* Draws a pad's sound, with the part that plays in full colour. */
import { sampleOf } from '../samples.js';
import { outline } from '../sampling.js';

const outlines = new Map(); // by sample, since the sound itself never changes

export function drawSample(canvas, id, patch, pad) {
  const ratio = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d'), css = getComputedStyle(canvas), s = id && sampleOf(id); g.clearRect(0, 0, w, h);
  if (!s) return;
  const bars = Math.min(400, Math.floor(w / 2)), key = `${id} ${bars}`;
  if (!outlines.has(key)) { if (outlines.size > 60) outlines.clear(); outlines.set(key, outline(s, bars)); }
  const o = outlines.get(key), a = patch[`pad${pad + 1}.start`], b = patch[`pad${pad + 1}.end`], from = Math.min(a, b), to = Math.max(a, b);
  for (let k = 0; k < bars; k++) {
    const at = k / bars, top = h / 2 - o[k * 2 + 1] * h / 2, bottom = h / 2 - o[k * 2] * h / 2; g.fillStyle = css.getPropertyValue(at >= from && at < to ? '--cobalt' : '--line');
    g.fillRect(k * w / bars, top, Math.max(1, w / bars - .5 * ratio), Math.max(ratio, bottom - top));
  }
}
