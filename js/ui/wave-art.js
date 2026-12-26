/* Small drawings of waves */
import { drawn, SIZE, sourceAt } from '../../audio/waves.js';
import { waveOf } from '../waves.js';

const outlines = new WeakMap(); // by recipe, since a saved one never changes: a changed wave is a new recipe
/* What the wave looks like with its corners rounded. Quicker than working out its harmonics, and near enough for a small picture. */
function outline(wave) {
  if (outlines.has(wave)) return outlines.get(wave);
  let now = drawn(wave); const wide = wave.smooth > .005 ? Math.min(SIZE / 3, Math.round(SIZE / 3 / Math.pow(512, 1 - wave.smooth))) : 0;
  for (let pass = 0; wide > 1 && pass < 2; pass++) { const next = new Float64Array(SIZE); let sum = 0; for (let k = -wide; k <= wide; k++) sum += now[(k + SIZE) % SIZE]; for (let i = 0; i < SIZE; i++) { next[i] = sum / (2 * wide + 1); sum += now[(i + wide + 1) % SIZE] - now[(i - wide + SIZE) % SIZE]; } now = next; }
  if (wide > 1) { const low = Math.min(...now), high = Math.max(...now); if (high - low > 1e-4) now = now.map(x => (x - low) / (high - low) * 2 - 1); }
  outlines.set(wave, now); return now;
}

/* at(x) gives the height from -1 to 1 for x from 0 to 1. turns: how many of them side by side */
export function drawLine(canvas, at, { turns = 1, line = 2, middle = false } = {}) {
  const ratio = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio); if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d'), css = getComputedStyle(canvas), edge = (line / 2 + 1) * ratio, y = v => h / 2 - Math.max(-1, Math.min(1, v)) * (h / 2 - edge); g.clearRect(0, 0, w, h);
  if (middle) { g.fillStyle = css.getPropertyValue('--line'); g.fillRect(0, h / 2 - ratio / 2, w, ratio); }
  g.strokeStyle = css.color; g.lineWidth = line * ratio; g.lineJoin = 'round'; g.beginPath();
  for (let x = 0; x <= w; x++) { const a = x / w * turns; g.lineTo(x, y(at(Math.min(.99999, a - Math.floor(a))))); } g.stroke();
}
const NONE = () => 0;
/* wave: a recipe, or the id of a saved one */
export function drawWave(canvas, wave, how) { const w = typeof wave === 'number' ? waveOf(wave) : wave, o = w && outline(w); drawLine(canvas, o ? x => o[Math.floor(x * SIZE)] : NONE, how); }
export const drawSource = (canvas, { src, times = 1, shift = 0, much = 1 }) => drawLine(canvas, x => { const a = x * Math.min(times, 8) + shift; return sourceAt(src, a - Math.floor(a)) * (.25 + .75 * much); });
