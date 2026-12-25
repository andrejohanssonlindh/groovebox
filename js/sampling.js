/* Working on recorded sound before it reaches a pad. Pure functions on plain arrays, tested in Node. */
export const LONGEST = 60; // seconds

export const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('') + Date.now().toString(36);

/* channels: one or two Float32Arrays. Made as loud as it can be, unless keepLevel. */
export function makeSample(channels, rate, keepLevel = false) {
  const n = Math.min(channels[0].length, Math.floor(rate * LONGEST)), k = Math.min(2, channels.length), data = new Int16Array(n * k);
  let peak = 0; for (let c = 0; c < k; c++) for (let i = 0; i < n; i++) { const a = Math.abs(channels[c][i]); if (a > peak) peak = a; }
  const gain = keepLevel ? 1 : Math.min(30, .92 / Math.max(peak, 1e-6));
  for (let c = 0; c < k; c++) for (let i = 0; i < n; i++) data[i * k + c] = Math.max(-1, Math.min(1, channels[c][i] * gain)) * 32767;
  return { rate, channels: k, data };
}

/* Finds where a recording really starts and ends. Returns [from, to] in frames, or null when it is only silence. */
export function findSound(x, rate) {
  let peak = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
  if (peak < .004) return null;
  const loud = peak * .08, soft = peak * .025; let from = 0, to = x.length - 1;
  while (from < to && Math.abs(x[from]) < loud) from++;
  while (to > from && Math.abs(x[to]) < soft) to--;
  return [Math.max(0, from - Math.round(rate * .004)), Math.min(x.length, to + Math.round(rate * .05))];
}

const frame = (s, i) => s.channels === 2 ? (s.data[i * 2] + s.data[i * 2 + 1]) / 65536 : s.data[i] / 32768;
export const lengthOf = s => s.data.length / s.channels / s.rate;

/* The outline of a sample, as `count` pairs of lowest and highest */
export function outline(s, count) {
  const n = s.data.length / s.channels, out = new Float32Array(count * 2);
  for (let k = 0; k < count; k++) {
    const a = Math.floor(k * n / count), b = Math.max(a + 1, Math.floor((k + 1) * n / count)), step = Math.max(1, Math.floor((b - a) / 200)); let low = 1, high = -1;
    for (let i = a; i < b; i += step) { const v = frame(s, i); if (v < low) low = v; if (v > high) high = v; }
    out[k * 2] = low; out[k * 2 + 1] = high;
  }
  return out;
}

export const equalSlices = (start, end, count) => Array.from({ length: count }, (_, i) => [start + (end - start) * i / count, start + (end - start) * (i + 1) / count]);

/* Cuts where the sound jumps up. Returns at most `most` parts of [start, end], 0 to 1. */
export function hitSlices(s, start, end, most) {
  const n = s.data.length / s.channels, hop = Math.round(s.rate * .005), first = Math.floor(start * n), last = Math.floor(end * n), energy = [];
  let before = 0;
  for (let i = first; i + hop <= last; i += hop) { let e = 0; for (let k = 0; k < hop; k++) { const v = frame(s, i + k); e += Math.abs(v) + Math.abs(v - before) * 2; before = v; } energy.push(e / hop); }
  const loudest = Math.max(...energy, 1e-6), rises = [];
  energy.forEach((e, i) => { const past = energy.slice(Math.max(0, i - 8), i), base = past.length ? past.reduce((a, b) => a + b) / past.length : 0; if (e > loudest * .12 && e > base * 1.7) rises.push([i, e - base]); });
  const hits = []; for (const [i, rise] of rises) { const h = hits.at(-1); if (h && i - h[0] < 14) { h[1] = Math.max(h[1], rise); continue; } hits.push([i, rise]); } // nothing closer than 70 ms
  if (!hits.length || hits[0][0] > 6) hits.unshift([0, Infinity]); else hits[0] = [0, Infinity];
  const kept = hits.sort((a, b) => b[1] - a[1]).slice(0, most).sort((a, b) => a[0] - b[0]);
  return kept.map(([i], k) => [k ? (first + Math.max(0, i * hop - hop * .4)) / n : start, k + 1 < kept.length ? (first + kept[k + 1][0] * hop - hop * .4) / n : end]);
}
