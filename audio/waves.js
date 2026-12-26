/* Waves made in the wave designer. A wave is a recipe:
   { id, name, layers: [{ src, op, much, times, shift }], fold, steps, smooth }
   Each layer is one of SOURCES, `times` of it in one turn, moved along by `shift` of its own turn, and put together with the layers before it by one of WAYS.
   The page turns a recipe into tables with tablesOf(); the engine only reads them, so nothing here allocates while sound is made.
   A wave knob holds a number: below FIRST a wave the instrument has itself, from FIRST on the id of a designed one. */
export const FIRST = 1000, SIZE = 2048, MOST_LAYERS = 6, MOST_TIMES = 16;
export const SOURCES = ['Sine', 'Triangle', 'Saw', 'Square', 'Pulse', 'Hump', 'Stairs', 'Grit'];
export const WAYS = ['Add', 'Subtract', 'Multiply', 'Bend', 'Highest'];

const LIMITS = [512, 362, 256, 181, 128, 91, 64, 45, 32, 23, 16, 11, 8, 6, 4, 3, 2, 1]; // how many harmonics each table has, half an octave apart
const ROW = SIZE + 1, LOUD = .56, PEAK = 1.3; // each table is as loud as Glöd's saw, unless that makes it too pointed
const STAIRS = [.2, .9, -.35, .55, -1, .1, -.7, 1];
const GRIT = Float32Array.from({ length: 48 }, (_, i) => { let x = Math.imul(i + 7, 374761393); x = Math.imul(x ^ x >>> 13, 1274126177); x ^= x >>> 16; return x / 2147483648; });
const SINES = Float64Array.from({ length: SIZE }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));

/* One turn of a source, x from 0 to 1. All start going up from the middle, where they can, so that they add up well. */
export function sourceAt(src, x) {
  switch (src) {
    case 1: return x < .25 ? 4 * x : x < .75 ? 2 - 4 * x : 4 * x - 4;
    case 2: return x < .5 ? 2 * x : 2 * x - 2;
    case 3: return x < .5 ? 1 : -1;
    case 4: return x < .125 ? 1 : -1;
    case 5: return 2 * Math.sin(Math.PI * x) - 1;
    case 6: return STAIRS[Math.floor(x * 8) & 7];
    case 7: { const at = x * GRIT.length, i = Math.floor(at), a = GRIT[i % GRIT.length], b = GRIT[(i + 1) % GRIT.length]; return a + (b - a) * (at - i); }
    default: return Math.sin(2 * Math.PI * x);
  }
}

const part = x => x - Math.floor(x);
const highest = list => { let top = 0; for (const x of list) top = Math.max(top, Math.abs(x)); return top; };

/* The wave as it is drawn, reaching 1 at its highest or lowest. All zeros if the layers cancel each other out. */
export function drawn({ layers, fold = 0, steps = 0 }) {
  let now = new Float64Array(SIZE);
  layers.forEach(({ src, op, much, times, shift }, n) => {
    const was = now, next = new Float64Array(SIZE);
    for (let i = 0; i < SIZE; i++) {
      const y = sourceAt(src, part(i / SIZE * times + shift)), x = was[i];
      if (!n) next[i] = y * much; else if (op === 1) next[i] = x - y * much; else if (op === 2) next[i] = x * (1 - much + much * y);
      else if (op === 3) { const at = part(i / SIZE + y * much * .5) * SIZE, k = Math.floor(at), a = was[k % SIZE], b = was[(k + 1) % SIZE]; next[i] = a + (b - a) * (at - k); }
      else if (op === 4) next[i] = x + (Math.max(x, y) - x) * much; else next[i] = x + y * much;
    }
    now = next;
  });
  const top = highest(now); if (top < 1e-4) return now.fill(0);
  const turns = Math.PI / 2 * (1 + 7 * fold * fold), by = Math.min(1, fold * 8), levels = Math.pow(2, 5 - 4 * steps);
  for (let i = 0; i < SIZE; i++) {
    let x = now[i] / top; if (fold > .005) x += (Math.sin(turns * x) - x) * by;
    now[i] = steps > .01 ? Math.round(x * levels / 2) / (levels / 2) : x;
  }
  const peak = highest(now); return peak < 1e-4 ? now.fill(0) : now.map(x => x / peak);
}

/* The wave as an LFO follows it, from -1 to 1, and after it the same wave with fewer and fewer harmonics, so that high notes stay clean. */
export function tablesOf(recipe) {
  const shape = drawn(recipe), smooth = recipe.smooth || 0, tables = new Float32Array(ROW * (LIMITS.length + 1)), sum = new Float64Array(SIZE), corner = Math.pow(512, 1 - smooth);
  const row = (k, values, gain, middle = 0) => { for (let i = 0; i < SIZE; i++) tables[k * ROW + i] = (values[i] - middle) * gain; tables[k * ROW + SIZE] = tables[k * ROW]; };
  const kept = new Map();
  for (let h = 1; h <= LIMITS[0]; h++) {
    let a = 0, b = 0; for (let i = 0; i < SIZE; i++) { const at = h * i; a += shape[i] * SINES[at + SIZE / 4 & SIZE - 1]; b += shape[i] * SINES[at & SIZE - 1]; }
    const less = 2 / SIZE * (smooth > .005 ? 1 / (1 + (h / corner) ** 2) : 1); a *= less; b *= less;
    if (Math.abs(a) + Math.abs(b) > 1e-7) for (let i = 0; i < SIZE; i++) { const at = h * i; sum[i] += a * SINES[at + SIZE / 4 & SIZE - 1] + b * SINES[at & SIZE - 1]; }
    if (LIMITS.includes(h)) kept.set(h, sum.slice());
  }
  let power = 0; for (const x of sum) power += x * x; const loud = Math.sqrt(power / SIZE);
  if (loud < 1e-5) return tables; // silent
  const gain = Math.min(LOUD / loud, PEAK / highest(sum)); LIMITS.forEach((h, k) => row(k + 1, kept.get(h), gain));
  const seen = smooth > .005 ? sum : shape; let low = Infinity, high = -Infinity; for (const x of seen) { low = Math.min(low, x); high = Math.max(high, x); }
  row(0, seen, 2 / (high - low), (high + low) / 2); return tables;
}

/* A straight line between the points of a table; x from 0 to 1 */
export function read(table, x) { const at = x * SIZE, i = at & SIZE - 1, a = table[i]; return a + (table[i + 1] - a) * (at - Math.floor(at)); }

/* All designed waves that the engine knows, shared by its instruments and LFOs */
export class Waves {
  constructor() { this.all = new Map(); }
  /* Without tables the wave is forgotten */
  put(id, tables) { if (tables) this.all.set(id, Array.from({ length: LIMITS.length + 1 }, (_, k) => tables.subarray(k * ROW, (k + 1) * ROW))); else this.all.delete(id); }
  /* The table for a sound, one turn of it. inc: how many turns in one sample. null when there is no such wave, and an instrument then plays its first one. */
  pick(id, inc) { const rows = this.all.get(id); if (!rows) return null; let k = 0; while (k < LIMITS.length - 1 && LIMITS[k] * inc > .5) k++; return rows[k + 1]; }
  /* The table for an LFO */
  slow(id) { return this.all.get(id)?.[0] || null; }
}

const RISE = .004, FALL = .15;
/* Plays the wave in the designer, beside the jam and without its effects */
export class Tryout {
  constructor(sampleRate) { this.sr = sampleRate; this.waves = new Waves(); this.now = 'a'; this.next = null; this.blend = 1; this.phase = 0; this.inc = 0; this.on = false; this.env = 0; this.up = 1 - Math.exp(-1 / (RISE * sampleRate)); this.down = 1 - Math.exp(-3 / (FALL * sampleRate)); this.step = 1 / (.012 * sampleRate); }
  /* A changed wave comes in softly. One that arrives meanwhile waits for its turn. */
  set(tables) { this.next = tables; }
  play(note) { this.inc = Math.min(.45, 440 * Math.pow(2, (note - 69) / 12) / this.sr); this.on = true; }
  stop() { this.on = false; }
  render(left, right, from, n) {
    if (this.next && this.blend >= 1) { this.now = this.now === 'a' ? 'b' : 'a'; this.waves.put(this.now, this.next); this.next = null; this.blend = 0; }
    if (!this.on && this.env < 1e-4) { this.env = 0; this.blend = 1; return; }
    const fresh = this.waves.pick(this.now, this.inc), old = this.waves.pick(this.now === 'a' ? 'b' : 'a', this.inc);
    for (let j = from; j < from + n; j++) {
      this.env += this.on ? (1 - this.env) * this.up : -this.env * this.down; if ((this.phase += this.inc) >= 1) this.phase -= 1;
      let y = fresh ? read(fresh, this.phase) : 0; if (this.blend < 1) { const was = old ? read(old, this.phase) : 0; y = was + (y - was) * this.blend; this.blend = Math.min(1, this.blend + this.step); }
      y *= this.env * .3; left[j] += y; right[j] += y;
    }
  }
}
