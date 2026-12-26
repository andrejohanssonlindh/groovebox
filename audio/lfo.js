import { read } from './waves.js';

/* A slow wave that moves one knob up and down around where it stands. Any knob of a track can have one.
   An LFO is { to, shape, rate, times, depth, sync, again }: the knob's name, one of SHAPES or the id of a designed wave, how fast from 0 to 1 and that how many times over,
   how far from 0 to 1, whether it keeps time with the beat, and whether it starts over at each note.
   With key it follows the note that sounds instead: rate then picks one of RATIOS, and times and sync count for nothing.
   It can also move another LFO: "cut@rate" is the speed of the LFO on "cut", and "cut@depth" how far that one goes. */
export const SHAPES = ['Sine', 'Rise', 'Fall', 'Square', 'Steps', 'Drift'];
export const SPANS = [128, 64, 32, 16, 8, 6, 4, 3, 2, 1]; // in time with the beat: how many steps one wave lasts
export const TIMES = [1, 2, 4, 8, 16, 32, 64, 128];
/* How many times as fast as the note itself. Whole and half ones blend with it, the odd ones ring like metal */
export const RATIOS = [.25, .5, .75, 1, 1.25, 1.41, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 11, 14];
export const ratioOf = rate => RATIOS[Math.round(rate * (RATIOS.length - 1))];
export const MOST_LFOS = 16; // on one track
export const DEEPEST = 2; // an LFO on an LFO on an LFO, and no further
export const RATE = '@rate', DEPTH = '@depth';
/* The LFO that a name like "cut@rate" is about, or null when it is about a knob */
export const parentOf = name => { const at = name.lastIndexOf('@'); return at < 0 ? null : name.slice(0, at); };
export const rootOf = name => name.split('@')[0];
export const nesting = name => name.split('@').length - 1;

export const spanOf = rate => SPANS[Math.round(rate * (SPANS.length - 1))];
export const lfoHertz = rate => .03 * Math.pow(2, 10 * rate);
export const reachOf = depth => depth * depth * .5; // to each side, as a part of the knob's whole range; fine near zero

/* The same number for the same turn, from -1 to 1, without having to remember any */
function luck(turn, seed) { let x = Math.imul(turn + 1, 374761393) ^ Math.imul(seed + 1, 668265263); x = Math.imul(x ^ x >>> 13, 1274126177); x ^= x >>> 16; return x / 2147483648; }

/* Where the wave is, from -1 to 1. `at` counts whole waves. table: that of a designed wave; one that is gone is a sine. */
export function waveAt(shape, at, seed = 0, table = null) {
  const turn = Math.floor(at), x = at - turn; if (table) return read(table, x);
  switch (shape) {
    case 1: return 2 * x - 1;
    case 2: return 1 - 2 * x;
    case 3: return x < .5 ? 1 : -1;
    case 4: return luck(turn, seed);
    case 5: { const a = luck(turn, seed), b = luck(turn + 1, seed); return a + (b - a) * x * x * (3 - 2 * x); }
    default: return Math.sin(2 * Math.PI * x);
  }
}

/* How much faster or slower a sound runs, `x` from -1 to 1 being where the wave is and `semis` how far it goes. A slow wave moves the
   pitch evenly in semitones, as vibrato does. A fast one moves the frequency itself, so that the note stays in tune under FM. */
export function bendBy(x, semis, hertz) {
  const fast = Math.max(0, Math.min(1, Math.log2(Math.max(hertz, 1) / 12))); // from 12 Hz to 24 Hz
  return (fast < 1 ? (1 - fast) * Math.pow(2, x * semis / 12) : 0) + (fast > 0 ? fast * (1 + x * (Math.pow(2, semis / 12) - 1)) : 0);
}

/* One LFO at work. out holds what it adds to its knob, one value for each sample of a chunk. */
export class Wave {
  constructor(chunk, seed) { this.out = new Float32Array(chunk); this.factor = new Float32Array(chunk); this.seed = seed; this.turns = 0; this.from = 0; this.hits = 0; this.at = 0; this.now = 0; this.value = 0; this.reach = 0; this.hertz = 0; this.byRate = this.byDepth = null; this.quick = null; this.fine = false; this.table = null; }
  restart(position) { this.turns = 0; this.from = position; this.hits++; this.at = 0; }
  /* position in steps, steps in a second, and the pitch that sounds, as a note number with everything between. atOnce: be there now, without rounding any corner */
  run(position, pace, sampleRate, note, atOnce = false) {
    const n = this.out.length, sync = this.sync && !this.key, base = this.key ? Math.min(18000, 440 * Math.pow(2, (note - 69) / 12) * ratioOf(this.rate)) : (sync ? pace / spanOf(this.rate) : lfoHertz(this.rate)) * this.times, { byRate, byDepth, out, seed } = this, luckSeed = seed + this.hits * 31, { table } = this;
    const width = this.high - this.low, reach = reachOf(this.depth) * width, by = base * n / sampleRate; this.hertz = base;
    if (atOnce) { this.at = this.turns; this.now = waveAt(this.shape, this.at, luckSeed, table) * reach; this.reach = reach; return; }
    let to = this.turns + by;
    if (sync && !byRate) { to = (position - this.from) * this.times / spanOf(this.rate); if (Math.abs(to - this.at) > 4 * by + 1e-6) this.at = to - by; } else this.at = this.turns; // the music jumped, or the speed was changed
    if (!this.fine) { this.at = this.turns = to; this.reach = reach; this.now += (waveAt(this.shape, to, luckSeed, table) * reach - this.now) * .2; return; } // corners are rounded over 2 ms, so that they do not click
    const slew = 1 - Math.exp(-1 / (sampleRate * Math.min(.0015, .01 / base))), step = (to - this.at) / n; let { at, now } = this;
    for (let j = 0; j < n; j++) {
      at += byRate ? step * Math.pow(2, 10 * byRate.out[j]) : step;
      this.reach += ((byDepth ? reachOf(Math.max(0, Math.min(1, this.depth + byDepth.out[j]))) * width : reach) - this.reach) * .02;
      now += (waveAt(this.shape, at, luckSeed, table) * this.reach - now) * slew; out[j] = now;
    }
    this.at = this.turns = at; this.now = now;
  }
}
