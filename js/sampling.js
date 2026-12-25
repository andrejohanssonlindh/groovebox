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

/* The outline of a sample, or of a part of it, as `count` pairs of lowest and highest */
export function outline(s, count, start = 0, end = 1) {
  const all = s.data.length / s.channels, first = Math.floor(start * all), n = Math.max(1, Math.floor((end - start) * all)), out = new Float32Array(count * 2);
  for (let k = 0; k < count; k++) {
    const a = Math.min(all - 1, first + Math.floor(k * n / count)), b = Math.min(all, Math.max(a + 1, first + Math.floor((k + 1) * n / count))), step = Math.max(1, Math.floor((b - a) / 200)); let low = 1, high = -1;
    for (let i = a; i < b; i += step) { const v = frame(s, i); if (v < low) low = v; if (v > high) high = v; }
    out[k * 2] = low; out[k * 2 + 1] = high;
  }
  return out;
}

export const equalSlices = (start, end, count) => Array.from({ length: count }, (_, i) => [start + (end - start) * i / count, start + (end - start) * (i + 1) / count]);

/* Where something is struck between two frames: [frame, how sudden], in order. Nothing closer together than 70 ms. */
function hitsIn(s, first, last) {
  const hop = Math.round(s.rate * .005), energy = []; let before = 0;
  for (let i = first; i + hop <= last; i += hop) { let e = 0; for (let k = 0; k < hop; k++) { const v = frame(s, i + k); e += Math.abs(v) + Math.abs(v - before) * 2; before = v; } energy.push(e / hop); }
  const loudest = energy.reduce((a, b) => Math.max(a, b), 1e-6), hits = [];
  energy.forEach((e, i) => {
    let base = 0; const from = Math.max(0, i - 8); for (let k = from; k < i; k++) base += energy[k] / (i - from);
    if (!(e > loudest * .12 && e > base * 1.7)) return;
    const h = hits.at(-1); if (h && i - h[0] < 14) h[1] = Math.max(h[1], e - base); else hits.push([i, e - base]);
  });
  return hits.map(([i, rise]) => [Math.max(first, Math.round(first + i * hop - hop * .4)), rise]);
}
/* For the engine, which plays every attack from its start when a sound is stretched */
export const marksOf = s => Int32Array.from(hitsIn(s, 0, s.data.length / s.channels), h => h[0]);

/* Cuts where the sound jumps up. Returns at most `most` parts of [start, end], 0 to 1. */
export function hitSlices(s, start, end, most) {
  const n = s.data.length / s.channels, first = Math.floor(start * n), last = Math.floor(end * n), hits = hitsIn(s, first, last);
  if (!hits.length || hits[0][0] - first > s.rate * .03) hits.unshift([first, Infinity]); else hits[0] = [first, Infinity];
  const kept = hits.sort((a, b) => b[1] - a[1]).slice(0, most).sort((a, b) => a[0] - b[0]);
  return kept.map(([at], k) => [k ? at / n : start, k + 1 < kept.length ? kept[k + 1][0] / n : end]);
}

/* The note a sound has, as a number where 60 is the C in the middle, or null when it has none, like a drum or a noise.
   Compares the sound with itself a little later, in a few places from its loudest moment on, and takes the note most of them agree on. */
export function findNote(s, start = 0, end = 1) {
  const n = s.data.length / s.channels, skip = Math.max(1, Math.round(s.rate / 22000)), rate = s.rate / skip, first = Math.floor(start * n), size = Math.min(Math.floor((end * n - first) / skip), Math.round(rate * 6));
  const longest = Math.min(Math.ceil(rate / 45), Math.floor(size / 3)), shortest = Math.floor(rate / 1400), span = Math.min(1300, size - longest - 2); if (span < 400) return null;
  const x = new Float32Array(size); for (let i = 0; i < size; i++) { let v = 0; for (let k = 0; k < skip; k++) v += frame(s, first + i * skip + k); x[i] = v / skip; }
  let loud = 0, top = 0; for (let i = 0; i + span < size; i += span >> 1) { let e = 0; for (let k = 0; k < span; k++) e += x[i + k] ** 2; if (e > top) { top = e; loud = i; } }
  const found = [], places = 7, room = size - longest - span - 2; if (top / span < 1e-6) return null;
  for (let p = 0; p < places; p++) {
    const at = Math.min(room, loud + Math.round(p * Math.min(rate * .12, (room - loud) / places))); if (at < 0) continue;
    const same = new Float32Array(longest + 2), peak = lag => { const a = same[lag - 1], b = same[lag], c = same[lag + 1]; return b - (a - c) ** 2 / 8 / (a - 2 * b + c || -1); }; let best = 0;
    for (let lag = shortest - 1; lag <= longest + 1; lag++) { let ab = 0, e = 1e-9; for (let k = 0; k < span; k++) { const a = x[at + k], b = x[at + k + lag]; ab += a * b; e += a * a + b * b; } same[lag] = 2 * ab / e; }
    for (let lag = shortest; lag <= longest; lag++) if (same[lag] > same[lag - 1] && same[lag] >= same[lag + 1]) best = Math.max(best, peak(lag));
    if (best < .8) continue;
    for (let lag = shortest; lag <= longest; lag++) if (same[lag] > .5 && peak(lag) > best * .92 && same[lag] > same[lag - 1] && same[lag] >= same[lag + 1]) { // the first good one, as the later ones are octaves below
      const a = same[lag - 1], b = same[lag], c = same[lag + 1], exact = lag + .5 * (a - c) / (a - 2 * b + c || 1); found.push(69 + 12 * Math.log2(rate / exact / 440)); break;
    }
  }
  if (found.length < 3) return null;
  const middle = found.sort((a, b) => a - b)[found.length >> 1]; return found.filter(f => Math.abs(f - middle) < .6).length > found.length / 2 ? middle : null;
}
