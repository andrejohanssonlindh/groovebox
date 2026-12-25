/* Draws the sound as a line. Steadied by starting at a rising zero crossing. */
import { audio } from './audio.js';

const data = new Float32Array(1024);

export function drawScope(canvas) {
  const ratio = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d'); audio.scope(data);
  let start = 0; while (start < 511 && !(data[start] <= 0 && data[start + 1] > 0)) start++;
  if (start === 511) start = 0;
  g.clearRect(0, 0, w, h); g.lineWidth = 2 * ratio; g.lineJoin = 'round'; g.strokeStyle = getComputedStyle(canvas).color; g.beginPath();
  for (let i = 0; i < 512; i++) g.lineTo(i / 511 * w, h / 2 - Math.max(-1, Math.min(1, data[start + i] * 1.4)) * (h / 2 - 2 * ratio));
  g.stroke();
}
