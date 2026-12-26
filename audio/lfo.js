/* A slow wave that moves one knob up and down around where it stands. Any knob of a track can have one.
   An LFO is { to, shape, rate, depth, sync, again }: the knob's name, one of SHAPES, how fast and how far from 0 to 1,
   whether it keeps time with the beat, and whether it starts over at each note. */
export const SHAPES = ['Sine', 'Rise', 'Fall', 'Square', 'Steps', 'Drift'];
export const SPANS = [128, 64, 32, 16, 8, 6, 4, 3, 2, 1]; // in time with the beat: how many steps one wave lasts
export const MOST_LFOS = 16; // on one track

export const spanOf = rate => SPANS[Math.round(rate * (SPANS.length - 1))];
export const lfoHertz = rate => .03 * Math.pow(2, 10 * rate);
export const reachOf = depth => depth * depth * .5; // to each side, as a part of the knob's whole range; fine near zero

/* The same number for the same turn, from -1 to 1, without having to remember any */
function luck(turn, seed) { let x = Math.imul(turn + 1, 374761393) ^ Math.imul(seed + 1, 668265263); x = Math.imul(x ^ x >>> 13, 1274126177); x ^= x >>> 16; return x / 2147483648; }

/* Where the wave is, from -1 to 1. `at` counts whole waves. */
export function waveAt(shape, at, seed = 0) {
  const turn = Math.floor(at), x = at - turn;
  switch (shape) {
    case 1: return 2 * x - 1;
    case 2: return 1 - 2 * x;
    case 3: return x < .5 ? 1 : -1;
    case 4: return luck(turn, seed);
    case 5: { const a = luck(turn, seed), b = luck(turn + 1, seed); return a + (b - a) * x * x * (3 - 2 * x); }
    default: return Math.sin(2 * Math.PI * x);
  }
}
