import { TRACKS } from '../controls.js';

/* A variation drawn small: drums as rows of hits, notes by pitch. This is the ornament on each tile. */
export function drawMini(canvas, pattern, type, colour) {
  const ratio = Math.min(3, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d'); g.clearRect(0, 0, w, h);
  if (!pattern) return;
  const len = pattern.steps.length, sx = w / len, gap = Math.min(sx * .3, ratio * 1.5);
  const lanes = TRACKS[type].rows; let low = 0, high = lanes - 1;
  if (!lanes) {
    const all = pattern.steps.flatMap(s => s.notes.map(x => x.n)); if (!all.length) return;
    low = Math.min(...all); high = Math.max(...all); const pad = Math.max(0, 11 - (high - low)) / 2; low -= pad; high += pad;
  }
  const rows = high - low + 1, rh = h / rows, size = Math.max(rh - (lanes ? Math.min(ratio, rh / 3) : 0), 2.5 * ratio);
  g.fillStyle = colour;
  pattern.steps.forEach((s, i) => s.notes.forEach(x => {
    g.globalAlpha = x.a ? 1 : .35 + .4 * x.c;
    const joined = s.tie ? gap + 1 : 0;
    g.fillRect(i * sx - joined, h - ((lanes ? x.n % lanes : x.n) - low + .5) * rh - size / 2, Math.max(sx - gap, ratio) + joined, size);
  }));
  g.globalAlpha = 1;
}
